/**
 * One possible match, drawn from the match's own published forecast.
 *
 * The model ships sampled timelines for the next round only. For every other fixture
 * the page draws one here, from nothing but the forecast's own distributions: the
 * score from the score grid, minutes from the goal bands, scorers, assists, shots and
 * cards from the players' chances, shot places from the shot maps. Nothing is added,
 * so the average of many samples is the forecast again (tools/check-samples.ts).
 */
import type {
  FixtureForecast,
  Heatmap,
  MatchEvent,
  MatchReport,
  MatchTimeline,
  Range,
  ReportPlayer,
} from "../../../contracts/forecast.ts";

const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const rate = (p: number) => -Math.log(1 - Math.min(p, 0.999));
/** Draws from the published quantiles, straight lines between them. */
const fromRange = (r: Range, u: number) => {
  const q: [number, number][] = [
    [0, Math.max(0, r.p05 - (r.p25 - r.p05) * 0.4)],
    [0.05, r.p05],
    [0.25, r.p25],
    [0.5, r.p50],
    [0.75, r.p75],
    [0.95, r.p95],
    [1, r.p95 + (r.p95 - r.p75) * 0.5],
  ];
  for (let i = 1; i < q.length; i++)
    if (u <= q[i]![0]) {
      const [a, x] = q[i - 1]!,
        [b, y] = q[i]!;
      return x + ((u - a) / (b - a)) * (y - x);
    }
  return r.p95;
};

/** A score and its goals that are already settled, because the match belongs to a season. */
export type Settled = {
  home: number;
  away: number;
  goals: { t: number; side: 0 | 1; player: string; assist?: string }[];
};
export function drawMatch(
  f: FixtureForecast,
  R: MatchReport,
  maps: Heatmap[],
  seed: number,
  set?: Settled,
): MatchTimeline {
  const fc = f.forecast!,
    r = rng(seed),
    teams = [R.home, R.away] as const,
    stats = [fc.stats.home, fc.stats.away] as const,
    bands = [R.goal_bands.home, R.goal_bands.away] as const,
    names = ["home", "away"] as const;
  const pick = <T>(items: readonly T[], w: (t: T, i: number) => number): T | undefined => {
    let sum = 0;
    const v = items.map((t, i) => Math.max(0, w(t, i)));
    for (const x of v) sum += x;
    if (sum <= 0) return undefined;
    let u = r() * sum;
    for (let i = 0; i < v.length; i++) {
      u -= v[i]!;
      if (u <= 0 && v[i]! > 0) return items[i];
    }
    return items.findLast((_, i) => v[i]! > 0);
  };
  const minute = (side: number) => {
    const b = bands[side]!,
      i = [0, 1, 2, 3, 4, 5].indexOf(pick([0, 1, 2, 3, 4, 5], (k) => b[k]!)!);
    return Math.min(89.8, i * 15 + 0.2 + r() * 14.7);
  };
  let u = r(),
    hg = 0,
    ag = 0;
  out: for (let h = 0; h < fc.grid.length; h++)
    for (let a = 0; a < fc.grid[h]!.length; a++) {
      u -= fc.grid[h]![a]!;
      if (u <= 0) {
        hg = h;
        ag = a;
        break out;
      }
    }
  if (set) {
    hg = set.home;
    ag = set.away;
  }
  const goals = [hg, ag],
    events: MatchEvent[] = [],
    outfield = (t: { players: ReportPlayer[] }) => t.players.filter((p) => p.position !== "Goalkeeper");
  const eleven = teams.map(
    (t) =>
      new Set(
        [...t.players]
          .sort((a, b) => (b.starts ?? 0) - (a.starts ?? 0))
          .slice(0, 16)
          .map((p) => p.player),
      ),
  );
  const keeper = teams.map(
    (t) =>
      t.players.filter((p) => p.position === "Goalkeeper").sort((a, b) => (b.starts ?? 0) - (a.starts ?? 0))[0]?.player,
  );
  const mapOf = (side: number, p: ReportPlayer | undefined) =>
    maps.find((m) => m.action === "shot" && m.subject.kind === "role" && m.subject.id === p?.position) ??
    maps.find((m) => m.action === "shot" && m.subject.kind === "club" && m.subject.id === (side ? f.away : f.home)) ??
    maps.find((m) => m.action === "shot");
  /** Where a shot starts, and how good a chance that place and angle make it. */
  const place = (side: number, p: ReportPlayer | undefined, better: boolean) => {
    const m = mapOf(side, p);
    let x = 94,
      y = 34;
    if (m) {
      const cells = m.cells
        .flatMap((row, i) => row.map((v, j) => ({ v, i, j })))
        .filter((c) => (c.j + 0.5) / m.cols > 0.66);
      const c = pick(cells, (q) => (better ? q.v * Math.max(0.05, (q.j / m.cols - 0.6) * 3) : q.v));
      if (c) {
        x = Math.min(103, ((c.j + r()) / m.cols) * 105);
        y = ((c.i + r()) / m.rows) * 68;
      }
    }
    const dx = 105 - x,
      dy = y - 34,
      angle = Math.abs(Math.atan2(7.32 * dx, dx * dx + dy * dy - 13.4)),
      d = Math.hypot(dx, dy);
    return {
      x: +x.toFixed(2),
      y: +y.toFixed(2),
      xg: +Math.min(0.78, 0.02 + angle * 0.34 * Math.exp(-d / 26)).toFixed(3),
    };
  };
  const shooter = (side: number) => {
    const T = teams[side]!,
      S = eleven[side]!;
    return pick(outfield(T), (p) =>
      S.has(p.player) ? (p.shots ? p.shots.mean * (p.plays ?? 0.5) : rate(p.score) * 7 + 0.05) : 0,
    );
  };
  for (let side = 0; side < 2; side++) {
    const T = teams[side]!,
      S = eleven[side]!,
      me = names[side]!,
      them = names[1 - side]!,
      st = stats[side]!,
      xg = side ? fc.expected_goals.away : fc.expected_goals.home;
    const helped = Math.min(0.92, T.players.reduce((a, p) => a + rate(p.assist), 0) / Math.max(0.2, xg));
    let busy: number[] = [];
    const told = set?.goals.filter((g) => g.side === side),
      safe = new Set(told?.flatMap((g) => [g.player, g.assist ?? ""]));
    if (told)
      for (const g of told) {
        busy.push(g.t);
        events.push({
          t: g.t,
          side: me,
          type: "goal",
          player: g.player,
          ...(g.assist ? { assist: g.assist } : {}),
          ...place(
            side,
            T.players.find((q) => q.player === g.player),
            true,
          ),
        });
      }
    const free = (t: number) => busy.every((b) => Math.abs(b - t) > 0.7),
      when = (draw: () => number) => {
        let t = draw();
        for (let k = 0; k < 12 && !free(t); k++) t = draw();
        busy.push(t);
        return +t.toFixed(3);
      };
    if (!told)
      for (let g = 0; g < goals[side]!; g++) {
        const p = pick(T.players, (q) => (S.has(q.player) ? rate(q.score) : 0))!,
          a =
            r() < helped
              ? pick(T.players, (q) => (q.player !== p.player && S.has(q.player) ? rate(q.assist) : 0))
              : undefined,
          at = place(side, p, true);
        events.push({
          t: when(() => minute(side)),
          side: me,
          type: "goal",
          player: p.player,
          ...(a ? { assist: a.player } : {}),
          ...at,
        });
      }
    const v = r(),
      on = Math.max(goals[side]!, Math.round(fromRange(st.shots_on_target, v))),
      total = Math.max(on + 1, Math.round(fromRange(st.shots, Math.min(1, Math.max(0, v + (r() - 0.5) * 0.3)))));
    for (let k = goals[side]!; k < total; k++) {
      const p = shooter(side);
      if (!p) break;
      const t = when(() => r() * 89.6 + 0.2),
        at = place(side, p, k < on);
      events.push({ t, side: me, type: "shot", player: p.player, ...at });
      if (k < on && keeper[1 - side])
        events.push({ t: +(t + 0.01).toFixed(3), side: them, type: "save", player: keeper[1 - side]!, x: 103, y: 34 });
    }
    // corners: as many as this side is expected to take, by whoever takes them for the club
    for (let k = Math.round(fromRange(st.corners, r())); k > 0; k--) {
      const p = pick(outfield(T), (q) => (S.has(q.player) ? (q.takes?.corners ?? rate(q.assist)) : 0));
      if (p)
        events.push({
          t: +(0.5 + r() * 89).toFixed(3),
          side: me,
          type: "corner",
          player: p.player,
          x: 105,
          y: r() < 0.5 ? 0 : 68,
        });
    }
    // offsides: the flag goes up for whoever is usually caught
    for (let k = st.offsides ? Math.round(fromRange(st.offsides, r())) : 0; k > 0; k--) {
      const p = pick(outfield(T), (q) => (S.has(q.player) ? (q.offsides?.mean ?? 0) : 0));
      if (p)
        events.push({
          t: when(() => r() * 89 + 0.4),
          side: me,
          type: "offside",
          player: p.player,
          x: +(72 + 28 * Math.sqrt(r())).toFixed(2),
          y: +(9 + 50 * r()).toFixed(2),
        });
    }
    const cards = Math.round(fromRange(st.yellow_cards, r())),
      seen = new Set<string>();
    for (let k = 0; k < cards; k++) {
      const p = pick(T.players, (q) => (S.has(q.player) && !seen.has(q.player) ? rate(q.yellow_card) : 0));
      if (!p) break;
      seen.add(p.player);
      events.push({ t: +(8 + Math.sqrt(r()) * 81).toFixed(3), side: me, type: "yellow", player: p.player });
    }
    if (r() < st.red_card) {
      const p = pick(T.players, (q) => (S.has(q.player) && !safe.has(q.player) ? rate(q.red_card) : 0));
      if (p) events.push({ t: +(25 + Math.sqrt(r()) * 64).toFixed(3), side: me, type: "red", player: p.player });
    }
  }
  // nobody shoots after being sent off
  for (const c of events.filter((e) => e.type === "red"))
    for (const e of events)
      if (e.player === c.player && e.side === c.side && e !== c && e.t > c.t) {
        const other = outfield(teams[c.side === "home" ? 0 : 1]!).find(
          (p) =>
            p.player !== c.player &&
            eleven[c.side === "home" ? 0 : 1]!.has(p.player) &&
            events.every((q) => q.type !== "red" || q.player !== p.player),
        );
        if (other) e.player = other.player;
      }
  events.sort((a, b) => a.t - b.t);
  return { fixture_id: f.id, seed, score: { home: hg, away: ag }, events, win_probability: live(f, R, events) };
}

/** Chances from each minute on: goals still to come are Poisson at the rate the goal bands leave, starting exactly at the published forecast. */
export function live(f: FixtureForecast, R: MatchReport, events: MatchEvent[]): MatchTimeline["win_probability"] {
  const fc = f.forecast!,
    left = (b: number[], t: number) =>
      b.reduce((a, v, i) => a + v * Math.min(1, Math.max(0, ((i + 1) * 15 - t) / 15)), 0),
    k0 = [
      fc.expected_goals.home / (left(R.goal_bands.home, 0) || 1),
      fc.expected_goals.away / (left(R.goal_bands.away, 0) || 1),
    ];
  const pois = (l: number) => {
    const v = [Math.exp(-l)];
    for (let i = 1; i < 12; i++) v.push((v[i - 1]! * l) / i);
    return v;
  };
  const at = (lh: number, la: number, d: number): [number, number, number] => {
    const a = pois(lh),
      b = pois(la);
    let h = 0,
      x = 0,
      w = 0;
    a.forEach((p, i) =>
      b.forEach((q, j) => {
        const m = d + i - j;
        if (m > 0) h += p * q;
        else if (m === 0) x += p * q;
        else w += p * q;
      }),
    );
    return [h, x, w];
  };
  const start = at(fc.expected_goals.home, fc.expected_goals.away, 0),
    fix = [fc.home / start[0], fc.draw / start[1], fc.away / start[2]];
  return Array.from({ length: 91 }, (_, t) => {
    let d = 0;
    for (const e of events) if (e.type === "goal" && e.t <= t) d += e.side === "home" ? 1 : -1;
    const p = at(left(R.goal_bands.home, t) * k0[0]!, left(R.goal_bands.away, t) * k0[1]!, d).map(
        (v, i) => v * fix[i]! ** (1 - t / 90),
      ),
      s = p[0]! + p[1]! + p[2]!;
    return { t, home: p[0]! / s, draw: p[1]! / s, away: p[2]! / s };
  });
}
