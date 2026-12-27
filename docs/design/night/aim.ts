/**
 * Where in the goal a shot goes. The knowledge comes from data/placement.json (scripts/data/placement.ts):
 * where each man shoots from, with which foot, and where such shots really ended.
 * All places in the goal are seen by the man shooting: right is plus.
 */
import type { Ev } from "./match.ts";
export type Part = { ends: number[]; goal: number[]; grid: string };
export type Placement = {
  basis: { shots: number; matches: number };
  grid: { w: number; h: number };
  levels: string;
  far: number[];
  side: number[];
  step: number;
  tw: number;
  th: number;
  table: Record<string, number[]>;
  players: {
    club: string;
    player: string;
    own: number;
    foot: string | null;
    right: number;
    headed: number;
    kick: Part | null;
    head: Part | null;
  }[];
};
/** One player's shots: ten ends that add up to one, the chance of a goal in each part of the frame, and the picture. */
export type Aim = { own: number; right: number; headed: number; ends: number[]; goes: number[]; grid: number[] };
export const mulberry = (a: number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sum = (v: number[]) => v.reduce((x, y) => x + y, 0),
  logit = (p: number) => Math.log(p / (1 - p)),
  odds = (x: number) => 1 / (1 + Math.exp(-x));

/** The forecast says how often he heads, hits the target and scores; the record says where. Both are kept. */
export function aimsOf(P: Placement, club: string, men: any[]): Record<string, Aim> {
  const out: Record<string, Aim> = {};
  for (const m of men) {
    const p = P.players.find((x) => x.club === club && x.player === m.player);
    if (!p?.kick || !m.shots?.mean || m.position === "Goalkeeper") continue;
    const headed = p.head
        ? Math.min(0.95, m.headed_shots?.mean !== undefined ? m.headed_shots.mean / m.shots.mean : p.headed)
        : 0,
      mix = (f: (q: Part) => number[]) => {
        const k = f(p.kick!),
          h = p.head ? f(p.head) : k;
        return k.map((v, i) => v * (1 - headed) + h[i]! * headed);
      };
    const raw = mix((q) => q.ends),
      hit = sum(raw.slice(0, 6)),
      said = m.shots_on_target?.mean !== undefined ? Math.min(0.9, m.shots_on_target.mean / m.shots.mean) : hit,
      ends = raw.map((v, i) => (i < 6 ? (v * said) / hit : (v * (1 - said)) / (1 - hit)));
    const goal = mix((q) => q.goal),
      rate = goal.map((g, i) => Math.min(0.98, Math.max(0.01, g / raw[i]!))),
      per = -Math.log(1 - Math.min(0.99, m.score ?? 0)) / (m.shots.mean * said || 1);
    let k = 0; // his own finishing: every part of the goal moves by the same odds
    for (let n = 0; n < 30; n++) {
      const now = sum(rate.map((r, i) => odds(logit(r) + k) * ends[i]!)) / said;
      k += logit(Math.min(0.95, Math.max(0.02, per))) - logit(now);
    }
    const cells = (q: Part) => {
      const v = Array.from(q.grid, (c) => P.levels.indexOf(c)),
        t = sum(v) || 1,
        on = sum(q.ends.slice(0, 6));
      return v.map((x) => (x / t) * on);
    };
    out[m.player] = {
      own: p.own,
      right: p.right,
      headed: +headed.toFixed(3),
      ends: ends.map((v) => +v.toFixed(4)),
      goes: rate.map((r) => +odds(logit(r) + k).toFixed(4)),
      grid: (() => {
        const g = mix(cells),
          t = Math.max(...g);
        return g.map((v) => Math.round((v / t) * 99));
      })(),
    };
  }
  return out;
}

/** Gives every shot of a match a real end point: one that a recorded shot of the same kind, place and result had. */
export function aimed(events: Ev[], P: Placement, seed: number): Ev[] {
  const rand = mulberry(seed ^ 0x5bd1),
    bin = (at: number[], v: number) => Math.max(0, Math.min(at.length - 2, at.findIndex((x) => v < x) - 1)),
    foot = new Map(P.players.map((p) => [p.player, p.right]));
  return events.map((e) => {
    if ((e.type !== "shot" && e.type !== "goal") || e.x === undefined || e.y === undefined) return e;
    const saved =
        e.type === "shot" &&
        events.some((s) => s.type === "save" && s.side !== e.side && s.t >= e.t && s.t - e.t < 0.12),
      res = e.type === "goal" ? "goal" : saved ? "saved" : "off",
      head = e.contact === "header";
    const left =
        !head && (e.contact === "left foot" || (e.contact !== "right foot" && rand() > (foot.get(e.player) ?? 0.72))),
      turn = left || (head && rand() < 0.5) ? -1 : 1,
      far = 105 - e.x,
      side = (e.y - 34) * turn;
    const dead = e.origin === "penalty" ? `penalty|${res}` : e.origin === "direct free kick" ? `free kick|${res}` : "",
      b = head ? "head" : "right",
      near = [
        dead,
        `${b}|${res}|${bin(P.far, far)}|${bin(P.side, side)}`,
        `right|${res}|${bin(P.far, far)}|${bin(P.side, side)}`,
        `right|${res}|3|2`,
      ]
        .map((k) => P.table[k])
        .find((g) => g && sum(g) >= 8)!;
    let u = rand() * sum(near),
      c = 0;
    for (; c < near.length - 1; c++) if ((u -= near[c]!) < 0) break;
    return {
      ...e,
      aim: [
        +((((c % P.tw) + rand()) * P.step - (P.tw * P.step) / 2) * turn).toFixed(2),
        +((Math.floor(c / P.tw) + rand()) * P.step).toFixed(2),
      ],
    };
  });
}

/** One shot of the picture: from x, y (metres, attacking right), to u, v in the goal, and how it ends. A blocked shot stops at `u` as a share of the way. */
export type Line = {
  x: number;
  y: number;
  u: number;
  v: number;
  end: "goal" | "saved" | "missed" | "blocked";
  with: "right" | "left" | "head";
  who?: string;
};
export type Own = {
  cols: number;
  rows: number;
  patterns: Record<string, { shot: number[]; headed: number[] }>;
  players: { club: string; player: string; places: string[]; own: [number, number, string][] }[];
};
export const LINES = 40;
/**
 * Forty shots that stand for the forecast: from the places he really shoots from, ending as such shots end.
 * How many go in, are saved, missed or blocked is what the forecast says; only which spot belongs to which is drawn.
 */
export function linesOf(
  P: Placement,
  O: Own,
  club: string,
  men: any[],
  aims: Record<string, Aim>,
  seed: number,
): Record<string, Line[]> {
  const rand = mulberry(seed ^ 0x2f17),
    bin = (at: number[], v: number) => Math.max(0, Math.min(at.length - 2, at.findIndex((x) => v < x) - 1)),
    pick = (w: number[]) => {
      let u = rand() * sum(w),
        i = 0;
      for (; i < w.length - 1; i++) if ((u -= w[i]!) < 0) break;
      return i;
    };
  type Spot = { x: number; y: number; b: Line["with"]; w: number; who?: string };
  const table = (s: Spot, res: string) => {
    const turn = s.b === "left" ? -1 : 1,
      k = `${s.b === "head" ? "head" : "right"}|${res}|${bin(P.far, 105 - s.x)}|${bin(P.side, (s.y - 34) * turn)}`;
    return P.table[k] ?? [];
  };
  const spotsOf = (name: string): Spot[] => {
    const p = O.players.find((q) => q.club === club && q.player === name),
      a = aims[name];
    if (!p || !a) return [];
    const w = p.own.length / (p.own.length + 25),
      out: Spot[] = p.own.map(([x, y, b]) => ({ x, y, b: b as Line["with"], w: w / p.own.length })),
      pat = p.places.map((k) => O.patterns[k]!),
      all = sum(pat.map((q) => sum(q.shot))) || 1;
    for (const q of pat)
      q.shot.forEach((n, c) => {
        if (!n) return;
        const x = (((c % O.cols) + 0.5) / O.cols) * 105,
          y = ((Math.floor(c / O.cols) + 0.5) / O.rows) * 68,
          k = (1 - w) / all,
          h = q.headed[c]!;
        if (x < 66) return;
        if (h) out.push({ x, y, b: "head", w: h * k });
        if (n > h)
          out.push({ x, y, b: "right", w: (n - h) * k * a.right }, { x, y, b: "left", w: (n - h) * k * (1 - a.right) });
      });
    const head = sum(out.filter((s) => s.b === "head").map((s) => s.w)),
      foot = sum(out.map((s) => s.w)) - head;
    return out.map((s) => ({
      ...s,
      who: name,
      w: s.w * (s.b === "head" ? a.headed / (head || 1) : (1 - a.headed) / (foot || 1)),
    }));
  };
  const share = (a: Aim) => {
    const on = a.ends.slice(0, 6),
      goal = sum(on.map((v, i) => v * a.goes[i]!));
    return { goal, saved: sum(on) - goal, missed: sum(a.ends.slice(6, 9)), blocked: a.ends[9]! };
  };
  const draw = (spots: Spot[], q: ReturnType<typeof share>): Line[] => {
    const keys = ["goal", "saved", "missed", "blocked"] as const,
      raw = keys.map((k) => q[k] * LINES),
      n = raw.map(Math.floor);
    raw
      .map((v, i) => ({ i, r: v - n[i]! }))
      .sort((x, y) => y.r - x.r)
      .slice(0, LINES - sum(n))
      .forEach((x) => {
        n[x.i]!++;
      });
    return keys.flatMap((end, i) => {
      const res = end === "missed" ? "off" : end,
        like = spots.map((s) => {
          const t = ["goal", "saved", "off", "blocked"].map((r) => sum(table(s, r)) + 1);
          return (s.w * t[["goal", "saved", "off", "blocked"].indexOf(res)]!) / sum(t);
        });
      return Array.from({ length: n[i]! }, (): Line => {
        const s = spots[pick(like)]!,
          jx = (rand() - 0.5) * 3,
          jy = (rand() - 0.5) * 3,
          x = Math.min(103.6, s.x + jx),
          y = Math.max(2, Math.min(66, s.y + jy)),
          turn = s.b === "left" ? -1 : 1,
          near = [
            table(s, res),
            P.table[`right|${res}|${bin(P.far, 105 - s.x)}|2`] ?? [],
            P.table[`right|${res}|3|2`]!,
          ].find((g) => sum(g) >= 8)!;
        if (end === "blocked")
          return {
            x: +x.toFixed(1),
            y: +y.toFixed(1),
            u: +((rand() - 0.5) * 5).toFixed(2),
            v: +(0.18 + rand() * 0.4).toFixed(2),
            end,
            with: s.b,
            who: s.who,
          };
        const c = pick(near),
          u = (((c % P.tw) + rand()) * P.step - (P.tw * P.step) / 2) * turn,
          v = (Math.floor(c / P.tw) + rand()) * P.step;
        return { x: +x.toFixed(1), y: +y.toFixed(1), u: +u.toFixed(2), v: +v.toFixed(2), end, with: s.b, who: s.who };
      });
    });
  };
  const named = men.filter((m) => aims[m.player]),
    out: Record<string, Line[]> = {};
  for (const m of named) {
    const s = spotsOf(m.player);
    if (s.length) out[m.player] = draw(s, share(aims[m.player]!)).map(({ who: _, ...l }) => l);
  }
  /* his shots in this match, which counts the chance that he plays at all */ const due = (m: any) =>
      m.shots.mean * (m.plays ?? 1),
    all = sum(named.map(due)) || 1,
    team = named.flatMap((m) => spotsOf(m.player).map((s) => ({ ...s, w: (s.w * due(m)) / all }))),
    q = { goal: 0, saved: 0, missed: 0, blocked: 0 };
  for (const m of named) {
    const s = share(aims[m.player]!);
    for (const k of Object.keys(q) as (keyof typeof q)[]) q[k] += (s[k] * due(m)) / all;
  }
  if (team.length) out[""] = draw(team, q);
  return out;
}
