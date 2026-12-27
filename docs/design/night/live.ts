/**
 * The match as it stands: every touch, shot and card up to a minute, and what is still to come from there.
 *
 * Shots, goals, saves, corners and cards are the model's. Touches in a scene that is played are the ones you see.
 * Between the scenes they are drawn from how each man's position uses the pitch, as often as the forecast expects
 * him and his side to have the ball. What is still to come always starts from the score, the men and the minute now.
 */
import { SIDES, type Side } from "./ink.ts";
import { empty, flipped, lay, level, shared, splat, type Action, type Field } from "./heat.ts";
import type { Range } from "./text.ts";

export type Spell = {
  player: string;
  position: string;
  on: number;
  off: number;
  /** Counts for the whole match, where the engine draws them. */ fouls?: number;
  fouled?: number;
  tackles_won?: number;
  interceptions?: number;
};
type Touch = { m: number; side: 0 | 1; who: string; /** Metres, attacking right. */ x: number; y: number };
export type Tally = {
  minutes: number;
  touches: number;
  shots: number;
  target: number;
  goals: number;
  xg: number;
  assists: number;
  saves: number;
  corners: number;
  offsides: number;
  yellow: number;
  red: number;
  fouled: number;
  fouls: number;
  tackles: number;
  cuts: number;
  /** Tries to go past a man with the ball, and those that came off. */ takes: number;
  past: number;
};
const none = (): Tally => ({
  minutes: 0,
  touches: 0,
  shots: 0,
  target: 0,
  goals: 0,
  xg: 0,
  assists: 0,
  saves: 0,
  corners: 0,
  offsides: 0,
  yellow: 0,
  red: 0,
  fouled: 0,
  fouls: 0,
  tackles: 0,
  cuts: 0,
  takes: 0,
  past: 0,
});
const mulberry = (a: number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const BENCH: Record<string, string> = {
  Goalkeeper: "Goalkeeper",
  Defender: "Defender",
  Midfielder: "Midfielder",
  Forward: "Forward",
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function createLive(D: any, M: any) {
  const events = [...D.tl.events].sort((a: any, b: any) => a.t - b.t) as any[],
    rand = mulberry(Number(D.tl.seed) || 7),
    gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(6.2832 * rand());
  const squad = Object.fromEntries(
    SIDES.map((s) => [s, new Map<string, any>(D.players[s].map((p: any) => [p.player, p]))]),
  ) as Record<Side, Map<string, any>>;
  const spells = D.tl.lineups as Record<Side, Spell[]>,
    spell = (s: Side, n: string) => spells[s].find((x) => x.player === n),
    playing = (s: Side, n: string, m: number) => {
      const x = spell(s, n);
      return !!x && m >= x.on && m < x.off;
    };

  /* ---------- touches ---------- */
  const touches: Touch[] = [],
    windows = M.scenes.map((s: any) => [M.minuteAt(s.start), M.minuteAt(s.end)] as const) as [number, number][];
  for (const q of M.acts) {
    if (q.who < 0) continue;
    const side = (q.who < 11 ? 0 : 1) as 0 | 1,
      m = Math.max(0.002, M.minuteAt(q.recv)) /* nothing has been touched before the kick-off */,
      sc = M.scenes.find((s: any) => q.recv >= s.start - 0.1 && q.recv <= s.end),
      who = sc?.cast.find((c: any) => c.i === q.who)?.name ?? M.nameAt(q.who, q.recv);
    touches.push({
      m,
      side,
      who,
      x: clamp(side ? 52.5 - q.b.x : q.b.x + 52.5, 0, 105),
      y: clamp(side ? 34 - q.b.z : q.b.z + 34, 0, 68),
    });
  }
  const places = D.maps.places,
    sums = new Map<string, Float64Array>(),
    placeOf = (s: Side, n: string) => {
      const own = D.maps.players[n]?.place;
      return own && places[own] ? own : (BENCH[squad[s].get(n)?.position] ?? "Midfielder");
    };
  const pick = (place: string) => {
    let c = sums.get(place);
    const g = places[place].touch as number[][],
      cols = g[0]!.length;
    if (!c) {
      let t = 0;
      c = Float64Array.from(g.flat(), (v) => (t += v));
      sums.set(place, c);
    }
    const u = rand() * c.at(-1)!;
    let a = 0,
      b = c.length - 1;
    while (a < b) {
      const k = (a + b) >> 1;
      if (c[k]! < u) a = k + 1;
      else b = k;
    }
    return { x: ((a % cols) + rand()) * (105 / cols), y: (Math.floor(a / cols) + rand()) * (68 / g.length) };
  };
  const hold = D.stats.home.possession as Range,
    share = clamp(hold.mean / 100 + gauss() * ((hold.p95 - hold.p05) / 330), 0.2, 0.8);
  let swing = 0;
  // Scenes that are played out hold more touches than the clock time they cover, so the rest of the match gives them back: the total stays what these positions really have.
  const shownFor = (() => {
    let sum = 0,
      last = -1;
    for (const [a, b] of [...windows].sort((x, y) => x[0] - y[0])) {
      sum += Math.max(0, Math.min(90, b) - Math.max(last, a));
      last = Math.max(last, b);
    }
    return sum;
  })();
  const usual = SIDES.reduce(
      (n, s) =>
        n +
        spells[s].reduce(
          (q, p) => q + (places[placeOf(s, p.player)].rate / 90) * Math.max(0, Math.min(90, p.off) - p.on),
          0,
        ),
      0,
    ),
    spare = clamp((usual - touches.length) / (usual * (1 - shownFor / 90)), 0.3, 1);
  for (let m = 0; m < 90; m++) {
    if (m % 5 === 0) swing = swing * 0.5 + gauss() * 0.3;
    const odds = (share / (1 - share)) * Math.exp(swing),
      h = odds / (1 + odds);
    SIDES.forEach((s, k) => {
      const own = 2 * (k ? 1 - h : h);
      for (const p of spells[s]) {
        if (m < p.on || m >= p.off) continue;
        const rate = (places[placeOf(s, p.player)].rate / 90) * own * spare;
        let left = Math.exp(-rate),
          n = 0,
          u = rand();
        while (u > left) {
          n++;
          left += (Math.exp(-rate) * rate ** n) / Array.from({ length: n }, (_, i) => i + 1).reduce((x, y) => x * y, 1);
          if (n > 12) break;
        }
        for (let i = 0; i < n; i++) {
          const at = m + rand();
          if (windows.some(([a, b]) => at >= a && at <= b)) continue;
          touches.push({ m: at, side: k as 0 | 1, who: p.player, ...pick(placeOf(s, p.player)) });
        }
      }
    });
  }
  touches.sort((a, b) => a.m - b.m);

  /* ---------- what is still to come ---------- */
  const goalsOf = (s: Side, m: number) => events.filter((e) => e.type === "goal" && e.side === s && e.t <= m).length;
  /** Share of a side's goals and shots that normally still falls after this minute. */
  const after = (s: Side, m: number) => {
    const b = D.bands[s] as number[],
      all = b.reduce((x, y) => x + y, 0);
    return b.reduce((x, v, i) => x + v * clamp(((i + 1) * 15 - m) / 15, 0, 1), 0) / all;
  };
  const pmf = (l: number) => {
    const p = [Math.exp(-l)];
    for (let i = 1; i < 11; i++) p.push((p[i - 1]! * l) / i);
    return p;
  };
  /** Goals still expected from both sides, so that they give exactly the win chances the model has for this minute. */
  const table = (D.tl.win_probability as { t: number; home: number; draw: number; away: number }[]).map((w) => {
    const now = goalsOf("home", w.t) - goalsOf("away", w.t),
      usual = SIDES.map((s) => Math.max(1e-4, D.xg[s] * after(s, w.t))) as [number, number],
      miss = (a: number, b: number) => {
        const H = pmf(usual[0] * Math.exp(a)),
          A = pmf(usual[1] * Math.exp(b));
        let win = 0,
          draw = 0;
        H.forEach((h, i) =>
          A.forEach((v, j) => {
            const d = now + i - j;
            if (d > 0) win += h * v;
            else if (!d) draw += h * v;
          }),
        );
        return (win - w.home) ** 2 + (draw - w.draw) ** 2 + 0.0004 * (a * a + b * b);
      };
    let a = 0,
      b = 0,
      best = miss(0, 0);
    if (w.t < 90)
      for (let step = 0.4; step > 0.01;) {
        let moved = false;
        for (const [x, y] of [
          [step, 0],
          [-step, 0],
          [0, step],
          [0, -step],
        ] as const) {
          const v = miss(a + x, b + y);
          if (v < best) {
            best = v;
            a += x;
            b += y;
            moved = true;
          }
        }
        if (!moved) step /= 2;
      }
    return [usual[0] * Math.exp(a), usual[1] * Math.exp(b)] as [number, number];
  });
  const toCome = (m: number): [number, number] => {
    if (m >= 90) return [0, 0];
    const i = Math.min(table.length - 1, Math.floor(m)),
      n = Math.min(table.length - 1, i + 1),
      f = m - i,
      shot = events.some((e) => e.type === "goal" && e.t > i && e.t <= n) ? 0 : f;
    return [0, 1].map((k) => table[i]![k]! + (table[n]![k]! - table[i]![k]!) * shot) as [number, number];
  };

  /* ---------- fouls ---------- */
  /** The cards and the free kicks on this page show some of a side's fouls. The forecast says how many there are in all; the others happen at any minute, by the men who foul most. */
  const fouls = SIDES.flatMap((s, k) => {
    const r = mulberry((Number(D.tl.seed) || 7) * 3 + k + 1),
      seen = events
        .filter(
          (e) =>
            ((e.type === "yellow" || e.type === "red") && e.side === s) || (e.type === "free kick" && e.side !== s),
        )
        .map((e) => ({ m: e.t as number, side: k, who: e.side === s ? (e.player as string) : "" })),
      q = D.stats[s].fouls as Range | undefined;
    if (!q) return [];
    if (spells[s].some((x) => x.fouls !== undefined)) {
      // the engine drew how many each man commits: those, no more, at minutes he was on the pitch
      const left = new Map(
        spells[s].map((x) => [x.player, (x.fouls ?? 0) - seen.filter((f) => f.who === x.player).length]),
      );
      for (const f of seen)
        if (!f.who) {
          const men = spells[s]
            .filter((x) => f.m >= x.on && f.m <= x.off && left.get(x.player)! > 0)
            .sort((a, b) => left.get(b.player)! - left.get(a.player)!);
          if (men[0]) {
            f.who = men[0].player;
            left.set(f.who, left.get(f.who)! - 1);
          }
        }
      for (const x of spells[s])
        for (let i = left.get(x.player)!; i > 0; i--)
          seen.push({ m: x.on + 0.3 + r() * Math.max(0.1, x.off - x.on - 0.6), side: k, who: x.player });
      return seen;
    }
    const total = Math.max(
        seen.length,
        Math.round(
          q.mean +
            clamp(Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2832 * r()), -2.4, 2.6) * ((q.p95 - q.p05) / 3.29),
        ),
      ),
      out = [...seen];
    while (out.length < total) {
      const m = 0.3 + r() * 89.4,
        men = spells[s]
          .filter((x) => m >= x.on && m < x.off)
          .map((x) => {
            const p = squad[s].get(x.player);
            return [
              x.player,
              p?.fouls?.mean ?? (p?.position === "Goalkeeper" ? 0.05 : p?.position === "Midfielder" ? 1.2 : 1),
            ] as const;
          });
      let u = r() * men.reduce((a, x) => a + x[1], 0);
      out.push({ m, side: k, who: men.find((x) => (u -= x[1]) <= 0)?.[0] ?? men.at(-1)?.[0] ?? "" });
    }
    return out;
  }).sort((a, b) => a.m - b.m);

  /** Tackles won and balls cut out. Each counts at the moment it is seen on the pitch; the few that found no place in the film fall in the minutes it skips. */
  const duels = (M.duels ?? []) as {
      side: number;
      player: string;
      kind: string;
      counted: boolean;
      t: number;
      stopped?: string;
    }[],
    seenWorks = duels
      .filter((d) => d.counted && d.kind !== "past")
      .map((d) => ({
        m: M.minuteAt(d.t) as number,
        side: d.side,
        who: d.player,
        kind: (d.kind === "tackle" ? "tackles" : "cuts") as "tackles" | "cuts",
      }));
  const works = [
    ...seenWorks,
    ...SIDES.flatMap((s, k) => {
      const r = mulberry((Number(D.tl.seed) || 7) * 5 + k + 1);
      return spells[s].flatMap((x) =>
        (["tackles", "cuts"] as const).flatMap((kind) =>
          Array.from(
            {
              length: Math.max(
                0,
                Math.round((kind === "tackles" ? x.tackles_won : x.interceptions) ?? 0) -
                  seenWorks.filter((w) => w.side === k && w.who === x.player && w.kind === kind).length,
              ),
            },
            () => ({ m: x.on + 0.3 + r() * Math.max(0.1, x.off - x.on - 0.6), side: k, who: x.player, kind }),
          ),
        ),
      );
    }),
  ];

  /** Take-ons: each counts as he goes past his man on the pitch, or as the tackle stops him. What the film skips falls in the minutes it skips. */
  const seenTakes = duels
    .filter((d) => d.kind === "past" || d.stopped)
    .map((d) =>
      d.kind === "past"
        ? { m: M.minuteAt(d.t) as number, side: d.side, who: d.player, won: true }
        : { m: M.minuteAt(d.t) as number, side: 1 - d.side, who: d.stopped!, won: false },
    );
  const takeons = [
    ...seenTakes,
    ...((D.takes ?? []) as { side: 0 | 1; player: string; tried: number; won: number }[]).flatMap((q) => {
      const x = spells[SIDES[q.side]!].find((y) => y.player === q.player),
        r = mulberry((Number(D.tl.seed) || 7) * 11 + q.side + q.player.length * 31 + q.player.charCodeAt(0));
      if (!x) return [];
      return [true, false].flatMap((won) =>
        Array.from(
          {
            length: Math.max(
              0,
              (won ? q.won : q.tried - q.won) -
                seenTakes.filter((s) => s.side === q.side && s.who === q.player && s.won === won).length,
            ),
          },
          () => ({
            m: x.on + 0.3 + r() * Math.max(0.1, x.off - x.on - 0.6),
            side: q.side as number,
            who: q.player,
            won,
          }),
        ),
      );
    }),
  ];

  /* ---------- so far ---------- */
  const tally = (m: number, s: Side, who?: string): Tally => {
    const v = none(),
      k = s === "home" ? 0 : 1,
      mine = (e: any) => e.side === s && (!who || e.player === who);
    for (const t of touches) {
      if (t.m > m) break;
      if (t.side === k && (!who || t.who === who)) v.touches++;
    }
    for (const f of fouls) {
      if (f.m > m) break;
      if (f.side === k && (!who || f.who === who)) v.fouls++;
    }
    for (const w of works) if (w.m <= m && w.side === k && (!who || w.who === who)) v[w.kind]++;
    for (const q of takeons)
      if (q.m <= m && q.side === k && (!who || q.who === who)) {
        v.takes++;
        if (q.won) v.past++;
      }
    for (const e of events) {
      if (e.t > m) break;
      if (e.type === "save" && !who && e.side !== s) v.target++;
      if (e.type === "goal" && e.side === s && e.assist && (!who || e.assist === who)) v.assists++;
      if (
        e.victim &&
        (!who || e.victim === who) &&
        (e.type === "yellow" || e.type === "red" ? e.side !== s : e.side === s)
      )
        v.fouled++;
      if (!mine(e)) continue;
      if (e.own_goal) {
        if (!who) v.goals++;
        continue;
      }
      /* no shot, and nobody's goal */ if (e.type === "shot" || e.type === "goal") {
        v.shots++;
        v.xg += e.xg ?? 0;
      }
      if (e.type === "goal") {
        v.goals++;
        v.target++;
      }
      if (e.type === "save") v.saves++;
      if (e.type === "corner") v.corners++;
      if (e.type === "offside") v.offsides++;
      if (e.type === "yellow") v.yellow++;
      if (e.type === "red") v.red++;
    }
    if (who) {
      const p = spell(s, who);
      v.minutes = p ? Math.max(0, Math.min(m, p.off) - p.on) : 0;
      for (const e of events)
        if (e.type === "save" && e.t <= m && e.side !== s) {
          const shot = events.findLast((x) => x.type === "shot" && x.side === s && x.t <= e.t && e.t - x.t < 0.2);
          if (shot?.player === who) v.target++;
        }
    }
    return v;
  };
  const held = (m: number) => {
    let h = 0,
      a = 0;
    for (const t of touches) {
      if (t.m > m) break;
      t.side ? a++ : h++;
    }
    return h + a ? (h / (h + a)) * 100 : hold.mean;
  };

  /** Lowest and highest in nine of ten matches that go on from here. */
  const span = (now: number, more: number): [number, number] => {
    if (more < 1e-6) return [now, now];
    const p = [Math.exp(-more)];
    let c = p[0]!,
      lo = c >= 0.05 ? 0 : -1,
      hi = c >= 0.95 ? 0 : -1;
    for (let i = 1; hi < 0 && i < 400; i++) {
      p.push((p[i - 1]! * more) / i);
      c += p[i]!;
      if (lo < 0 && c >= 0.05) lo = i;
      if (c >= 0.95) hi = i;
    }
    return [now + Math.max(0, lo), now + Math.max(0, hi)];
  };
  type Ahead = { now: number; end: number; lo: number; hi: number };
  const ahead = (now: number, more: number): Ahead => {
    const [lo, hi] = span(now, more);
    return { now, end: now + more, lo, hi };
  };

  type Take = { mean: number; low: number; high: number; success: number };
  /** Take-ons differ far more from match to match than chance alone, so the range comes from the forecast and narrows with the time left. */
  const tries = (
    now: number,
    more: number,
    q: { mean: number; low: number; high: number } | undefined,
    share = 1,
  ): Ahead => {
    if (!q || q.mean <= 0) return ahead(now, more);
    const f = Math.sqrt(Math.max(0, more / (q.mean * share)));
    return {
      now,
      end: now + more,
      lo: now + Math.max(0, Math.round(more - (q.mean - q.low) * share * f)),
      hi: now + Math.max(0, Math.round(more + (q.high - q.mean) * share * f)),
    };
  };
  const sideTakes = Object.fromEntries(
    SIDES.map((s) => {
      const l = Object.entries((D.takeons?.[s] ?? {}) as Record<string, Take>).map(([n, q]) => {
        const p = squad[s].get(n),
          plays = p?.plays ?? 0;
        return { all: q.mean * plays, won: q.mean * plays * q.success };
      });
      return [s, l.reduce((a, q) => ({ all: a.all + q.all, won: a.won + q.won }), { all: 0, won: 0 })];
    }),
  ) as Record<Side, { all: number; won: number }>;
  const club = (m: number, s: Side) => {
    const k = s === "home" ? 0 : 1,
      t = tally(m, s),
      L = toCome(m),
      st = D.stats[s],
      left = L[k]! / D.xg[s],
      time = clamp(1 - m / 90, 0, 1),
      got = held(m),
      mineNow = k ? 100 - got : got,
      usual = st.possession.mean;
    const first = events.find((e) => e.type === "goal" && e.t <= m),
      all = L[0] + L[1],
      against = goalsOf(s === "home" ? "away" : "home", m),
      lost = tally(m, s).red;
    return {
      tally: t,
      held: { now: mineNow, end: mineNow * (1 - time) + usual * time },
      goals: ahead(t.goals, L[k]!),
      shots: ahead(t.shots, st.shots.mean * left),
      target: ahead(t.target, st.shots_on_target.mean * left),
      corners: ahead(t.corners, st.corners.mean * left),
      yellow: ahead(t.yellow, st.yellow_cards.mean * after(s, m)),
      takes: ahead(t.takes, sideTakes[s].all * time),
      past: ahead(t.past, sideTakes[s].won * time),
      red: lost ? 1 : 1 - (1 - st.red_card) ** time,
      scoresFirst: first ? (first.side === s ? 1 : 0) : all ? (L[k]! / all) * (1 - Math.exp(-all)) : 0,
      clean: against ? 0 : Math.exp(-L[1 - k]!),
    };
  };

  /* ---------- one player ---------- */
  type Worth = Record<string, number>;
  const scale = D.scale as null | {
    worth: Record<string, Worth>;
    on_pitch: Record<
      string,
      { start: number; per_90: number; per_90_squared: number; goal_for: number; goal_against: number }
    >;
    red_cost_per_90: number;
    unexplained?: Record<string, [number, number]>;
    spread: number;
    roles: Record<string, [number, number, number, number, number]>;
  };
  const count = (list: any[], s: Side, a: number, b: number) =>
    list.filter((e) => e.type === "goal" && e.side === s && e.t > a && e.t <= b).length;
  /** The model's rating before the last bend, from counts and time on the pitch. The formula is the one in rating-scale.json. */
  const raw = (role: string, t: number, c: Worth, own: number, against: number, extra: number) => {
    const o = scale!.on_pitch[role]!,
      [a, b, q, sd, k] = scale!.roles[role]!,
      v =
        o.start +
        o.per_90 * t +
        o.per_90_squared * t * t +
        Object.entries(c).reduce((x, [n, z]) => x + (scale!.worth[role]![n] ?? 0) * z, 0) +
        o.goal_for * own +
        o.goal_against * against +
        extra;
    return scale!.spread * ((v - a - b * t - q * t * t) / sd + k * Math.min(t, 1));
  };
  const shown = (x: number) => (x > 0 ? 6.5 + 3.5 * Math.tanh(x / 3.5) : 6.5 + 6.5 * Math.tanh(x / 6.5)),
    hidden = (r: number) =>
      r > 6.5
        ? 3.5 * Math.atanh(Math.min(0.999, (r - 6.5) / 3.5))
        : 6.5 * Math.atanh(Math.max(-0.999, (r - 6.5) / 6.5));
  /** What this page cannot see him do (tackles, interceptions, crosses, fouls) counts as much as the forecast expects of him in 90 minutes. */
  const unseen = new Map<string, number>(),
    usualOf = (s: Side, p: any): number => {
      const key = `${s}:${p.player}`,
        had = unseen.get(key);
      if (had !== undefined) return had;
      const f = Math.max(0.2, (p.minutes?.mean ?? 90) / 90),
        shots = (p.shots?.mean ?? 0) / f,
        goals = -Math.log(1 - Math.min(0.95, p.score ?? 0)) / f,
        on = Math.max(0, shots * 0.33 - goals);
      const x = raw(
          p.position,
          1,
          {
            goal: goals,
            assist: -Math.log(1 - Math.min(0.95, p.assist ?? 0)) / f,
            shot_on_target: on,
            shot_off_target: Math.max(0, shots - on - goals),
            save: (p.saves?.mean ?? 0) / f,
          },
          D.xg[s],
          D.xg[s === "home" ? "away" : "home"],
          0,
        ),
        gap = ((hidden(p.rating.mean) - x) * scale!.roles[p.position]![3]) / scale!.spread;
      unseen.set(key, gap);
      return gap;
    };
  /**
   * The rest of his match: passes, duels and positions that no count here records. The forecast draws it at random for every simulated match,
   * so this one match has to draw it too; without it everyone would end near 6.5. If the engine sends the rating it drew, that one is used.
   */
  const luck = new Map<string, number>(),
    luckOf = (s: Side, who: string, role: string, f: number): number => {
      const key = `${s}:${who}`;
      let z = luck.get(key);
      if (z === undefined) {
        let h = (Number(D.tl.seed) || 7) ^ 0x9e3779b9;
        for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
        const r = mulberry(h >>> 0);
        r();
        z = clamp(Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2832 * r()), -2.8, 2.8);
        luck.set(key, z);
      }
      const u = scale!.unexplained?.[role] ?? [0, 0];
      return z * (u[0] * Math.min(1, f * 6) + u[1] * f);
    };
  /** The model's own rating of what he has done up to this minute. */
  const rating = (m: number, s: Side, who: string): number | null => {
    const x = spell(s, who),
      drawn = (x as { rating?: number } | undefined)?.rating;
    if (!x || !scale) return null;
    const v = judged(m, s, who, drawn === undefined);
    if (v === null || drawn === undefined) return v === null ? null : clamp(shown(v), 1, 10);
    // The engine drew his rating for this match: he arrives there exactly, with every goal and save counted when it happens.
    const end = judged(90, s, who, false)!,
      f = tally(m, s, who).minutes / Math.max(1, tally(90, s, who).minutes);
    return clamp(shown(v + (hidden(drawn) - end) * f), 1, 10);
  };
  const judged = (m: number, s: Side, who: string, lucky: boolean): number | null => {
    const p = squad[s].get(who),
      x = spell(s, who);
    if (!p?.rating || !scale?.roles[p.position] || !x) return null;
    const t = tally(m, s, who);
    if (t.minutes < 1) return null;
    const f = t.minutes / 90,
      to = Math.min(m, x.off),
      sent = events.find((e) => e.type === "red" && e.side === s && e.player === who && e.t <= m);
    return raw(
      p.position,
      f,
      {
        goal: t.goals,
        assist: t.assists,
        shot_on_target: Math.max(0, t.target - t.goals),
        shot_off_target: Math.max(0, t.shots - t.target),
        save: t.saves,
      },
      count(events, s, x.on, to),
      count(events, s === "home" ? "away" : "home", x.on, to),
      usualOf(s, p) * f +
        (lucky ? luckOf(s, who, p.position, f) : 0) -
        (sent ? (scale.red_cost_per_90 * (90 - sent.t)) / 90 : 0),
    );
  };
  const player = (m: number, s: Side, who: string) => {
    const p = squad[s].get(who),
      x = spell(s, who),
      t = tally(m, s, who),
      k = s === "home" ? 0 : 1,
      left = toCome(m)[k]! / D.xg[s],
      time = clamp(1 - m / 90, 0, 1),
      plays = clamp(p?.plays ?? 1, 0.02, 1),
      starts = clamp(p?.starts ?? plays, 0, plays);
    const state = !x || m < x.on ? "bench" : m >= x.off && x.off < 90 ? "off" : "on";
    /** On the pitch he keeps his usual rate; on the bench he first has to come on; once off, nothing more can happen. */
    const factor =
        state === "off"
          ? 0
          : state === "on"
            ? 1 / plays
            : m < 1
              ? 1
              : clamp((plays - starts) / (1 - starts || 1), 0.02, 1) / plays,
      usual = p?.minutes?.mean ? p.minutes.mean / 90 : 1;
    const more = (q: number) => 1 - Math.exp(Math.log(1 - Math.min(0.999, q)) * left * factor),
      later = (r?: Range) =>
        r ? (r.mean / usual) * left * (state === "off" ? 0 : state === "on" ? 1 : factor * plays) : 0,
      rate = (places[placeOf(s, who)].rate as number) * Math.exp(D.traits?.[who]?.hub ?? 0); // the usual count of his place, times how much more or less his side looks for him
    const tk = D.takeons?.[s]?.[who] as (Take & Range) | undefined;
    return {
      tally: t,
      state,
      spell: x,
      rating: rating(m, s, who),
      score: t.goals ? 1 : more(p?.score ?? 0),
      again: t.goals ? more(p?.score ?? 0) : 0,
      assist: t.assists ? 1 : more(p?.assist ?? 0),
      shots: ahead(t.shots, later(p?.shots)),
      fouls: ahead(t.fouls, later(p?.fouls)),
      tackles: ahead(t.tackles, later(p?.tackles)),
      cuts: ahead(t.cuts, later(p?.cuts)),
      takes: tries(t.takes, tk ? later(tk) : 0, tk),
      past: tries(t.past, tk ? later(tk) * tk.success : 0, tk, tk?.success ?? 1),
      saves: ahead(
        t.saves,
        (p?.saves?.mean ?? 0) * (toCome(m)[1 - k]! / D.xg[s === "home" ? "away" : "home"]) * (state === "on" ? 1 : 0),
      ),
      touches: ahead(
        t.touches,
        state === "off"
          ? 0
          : rate * time * (2 * (D.stats[s].possession.mean / 100)) * (state === "on" ? 1 : factor * plays * 0.35),
      ),
      yellow: t.yellow ? 1 : p?.card === undefined ? undefined : 1 - (1 - p.card) ** (time * factor),
      red: t.red
        ? 1
        : p?.red === undefined
          ? undefined
          : 1 - (1 - Math.min(0.9, p.red * (t.yellow ? 3 : 1))) ** (time * factor),
    };
  };
  /** The highest rated man up to this minute; at full time he is the man of the match. */
  const star = (m: number): { side: Side; player: string; rating: number } | null => {
    let top: { side: Side; player: string; rating: number } | null = null;
    for (const s of SIDES)
      for (const x of spells[s]) {
        const r = m > x.on ? rating(m, s, x.player) : null;
        if (r !== null && (!top || r > top.rating)) top = { side: s, player: x.player, rating: r };
      }
    return top;
  };
  /** Chance of ending as the best rated man: the forecast at the start, more and more what has happened. */
  let bestAt = -1,
    bestList = new Map<string, number>();
  const best = (m: number) => {
    const key = Math.floor(m * 2);
    if (key === bestAt) return bestList;
    bestAt = key;
    if (m >= 89.99) {
      const w = star(m);
      bestList = new Map(w ? [[`${w.side}:${w.player}`, 1]] : []);
      return bestList;
    }
    const rest = Math.max(0.02, 1 - m / 90),
      men = SIDES.flatMap((s) =>
        D.players[s].map((p: any) => {
          const x = spell(s, p.player),
            on = x && m >= x.on,
            r = on ? rating(m, s, p.player) : null,
            sd = p.rating ? Math.max(0.12, ((p.rating.p95 - p.rating.p05) / 3.29) * Math.sqrt(rest)) : 0.5;
          return {
            id: `${s}:${p.player}`,
            w:
              (p.best ?? 0) ** rest *
              (r === null ? (m > 1 && !on ? rest ** 3 : 1) : Math.exp(((r - 6.5) / sd) * 1.4 * (1 - rest))),
          };
        }),
      );
    const all = men.reduce((a: number, b: any) => a + b.w, 0) || 1;
    bestList = new Map(men.map((x: any) => [x.id, x.w / all]));
    return bestList;
  };

  /* ---------- the maps, grown touch by touch ---------- */
  type Grid = { a: Field; n: number; m: number; hits: number };
  const grids = new Map<string, Grid>();
  /** Everything one side, or one man, has done up to this minute, always attacking right. */
  const grid = (m: number, action: Action, s: Side, who?: string): Grid => {
    const key = `${action}:${s}:${who ?? ""}`,
      k = s === "home" ? 0 : 1;
    let g = grids.get(key);
    if (!g || g.m > m) {
      g = { a: empty(), n: 0, m: -1, hits: 0 };
      if (grids.size > 40) grids.clear();
      grids.set(key, g);
    }
    if (action === "touch")
      for (; g.n < touches.length && touches[g.n]!.m <= m; g.n++) {
        const t = touches[g.n]!;
        if (t.side === k && (!who || t.who === who)) {
          g.hits++;
          splat(g.a, t.x, t.y, who ? 5.6 : 5);
        }
      }
    else
      for (; g.n < events.length && events[g.n]!.t <= m; g.n++) {
        const e = events[g.n]!;
        if (
          (e.type === "shot" || e.type === "goal") &&
          !e.own_goal &&
          e.side === s &&
          (!who || e.player === who) &&
          e.x !== undefined
        ) {
          g.hits++;
          splat(g.a, e.x, e.y, 4);
        }
      }
    g.m = m;
    return g;
  };
  const hits = (m: number, action: Action, s: Side, who?: string) => grid(m, action, s, who).hits;
  /** The map as the pitch lies: the home side attacks right, the visitors left. */
  const paint = (m: number, action: Action, side: Side | "both", who?: string): Uint8Array => {
    if (side !== "both") {
      const f = level(grid(m, action, side, who).a, action === "shot" ? 1.6 : who ? 2.4 : 4);
      return side === "home" ? lay(f, null) : lay(null, flipped(f));
    }
    const h = grid(m, action, "home").a,
      a = flipped(grid(m, action, "away").a);
    return action === "shot" ? lay(level(h, 1.6), level(a, 1.6)) : lay(...shared(h, a, 4));
  };
  const shots = (m: number, s?: Side, who?: string) =>
    events
      .filter(
        (e) =>
          (e.type === "shot" || e.type === "goal") &&
          !e.own_goal &&
          e.x !== undefined &&
          e.t <= m &&
          (!s || e.side === s) &&
          (!who || e.player === who),
      )
      .map((e) => ({
        side: e.side as Side,
        goal: e.type === "goal",
        xg: e.xg ?? 0.03,
        x: e.side === "away" ? 105 - e.x : e.x,
        y: e.side === "away" ? 68 - e.y : e.y,
      }));
  const W = D.tl.win_probability as { t: number; home: number; draw: number; away: number }[];
  /** The model's win chances at this minute; they jump when a goal is counted, not before. */
  const win = (m: number) => {
    const i = Math.min(W.length - 1, Math.max(0, Math.floor(m))),
      n = Math.min(W.length - 1, i + 1),
      f = events.some((e) => e.type === "goal" && e.t > i && e.t <= n)
        ? events.some((e) => e.type === "goal" && e.t > i && e.t <= m)
          ? 1
          : 0
        : m - i,
      a = W[i]!,
      b = W[n]!,
      v = (k: "home" | "draw" | "away") => a[k] + (b[k] - a[k]) * f;
    return { home: v("home"), draw: v("draw"), away: v("away") };
  };
  return {
    win,
    touches,
    spells,
    spell,
    playing,
    tally,
    club,
    player,
    best,
    star,
    paint,
    hits,
    shots,
    toCome,
    held,
    count: (m: number) => {
      let a = 0,
        b = touches.length;
      while (a < b) {
        const k = (a + b) >> 1;
        if (touches[k]!.m <= m) a = k + 1;
        else b = k;
      }
      return a * 1000 + events.filter((e) => e.t <= m).length;
    },
  };
}
export type Live = ReturnType<typeof createLive>;
