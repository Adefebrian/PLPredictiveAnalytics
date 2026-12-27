/**
 * When does a real player without the ball start a run, and which one? For every spell on the ball, each of his team mates
 * either set off or did not. Four logistic fits, one a kind of run, learn what made the difference. Each match is tested
 * with weights fitted on the other five. Source: SkillCorner open data (MIT). Writes data/runs.json.
 *   bun scripts/data/runs.ts
 */
import { join } from "node:path";
import { matches, logit } from "./lib/tracking.ts";
import { GROUPS, KINDS, LOOKS, lastLine, views, type Group, type Kind } from "../../docs/design/night/brain.ts";
import type { Spot } from "../../docs/design/night/choose.ts";
const KIND: Record<string, Kind> = {
  run_ahead_of_the_ball: "go",
  behind: "go",
  pulling_wide: "wide",
  overlap: "wide",
  underlap: "wide",
  pulling_half_space: "wide",
  support: "short",
  coming_short: "short",
  dropping_off: "short",
  cross_receiver: "box",
};
export const GROUP: Record<string, Group> = {
  LCB: "CB",
  RCB: "CB",
  CB: "CB",
  LB: "FB",
  RB: "FB",
  LWB: "FB",
  RWB: "FB",
  DM: "DM",
  LDM: "DM",
  RDM: "DM",
  LM: "CM",
  RM: "CM",
  AM: "AM",
  LW: "W",
  RW: "W",
  LF: "W",
  RF: "W",
  CF: "CF",
};
type Case = { x: Float64Array; kind: number };
const all: Case[][] = [],
  shapes: Record<string, number[][]> = {};
let spells = 0;
for (const part of await Promise.all(
  (await matches()).map(async (m) => {
    const place = new Map<string, Group>();
    for (const r of m.rows) if (GROUP[r.player_position!]) place.set(r.player_id!, GROUP[r.player_position!]!);
    const runs = new Map<string, Map<string, Record<string, string>>>();
    for (const r of m.rows)
      if (r.event_type === "off_ball_run" && KIND[r.event_subtype!]) {
        const k = r.associated_player_possession_event_id!,
          l = runs.get(k) ?? new Map();
        if (!l.has(r.player_id!)) l.set(r.player_id!, r);
        runs.set(k, l);
      }
    const own = m.rows
        .filter((r) => r.event_type === "player_possession")
        .sort((a, b) => +a.frame_start! - +b.frame_start!),
      frames = await m.frames(new Set(own.map((r) => +r.frame_start!))),
      cases: Case[] = [],
      mine: [string, number[]][] = [];
    let side = "",
      won = 0;
    for (const r of own) {
      const n = +r.frame_start!;
      if (r.team_id !== side) {
        side = r.team_id!;
        won = n;
      }
      const flip = r.attacking_side === "left_to_right" ? 1 : -1,
        l = frames.get(n);
      if (!l) continue;
      const pt = (p: { x: number; y: number }): Spot => ({ x: 52.5 + p.x * flip, y: 34 - p.y * flip });
      const me = l.find((p) => String(p.id) === r.player_id),
        foes = l.filter((p) => String(m.team.get(p.id)) !== r.team_id).map(pt);
      if (!me || foes.length < 9) continue;
      spells++;
      const ball = pt(me),
        sight = {
          ball,
          foes,
          line: lastLine(foes),
          time: Math.min(...foes.map((f) => Math.hypot(f.x - ball.x, f.y - ball.y))),
          keeps: (+r.frame_end! - n) / 10,
          since: (n - won) / 10,
        },
        set = runs.get(r.event_id!);
      for (const p of l) {
        if (p === me || String(m.team.get(p.id)) !== r.team_id || m.keeper.has(p.id)) continue;
        const g = place.get(String(p.id));
        if (!g) continue;
        const q = set?.get(String(p.id)),
          kind = q ? KINDS.indexOf(KIND[q.event_subtype!]!) : -1;
        cases.push({ x: views(pt(p), sight, g), kind });
        if (q) {
          const a = pt({ x: +q.x_start!, y: +q.y_start! }),
            b = pt({ x: +q.x_end!, y: +q.y_end! }),
            out = a.y >= 34 ? 1 : -1,
            s = +q.duration!;
          if (s > 0.6 && s < 7)
            mine.push([
              `${g}:${KINDS[kind]}`,
              [b.x - a.x, (b.y - a.y) * out, s, (+q.frame_start! - n) / 10].map((v) => Math.round(v * 10) / 10),
            ]);
        }
      }
    }
    return { cases, mine };
  }),
)) {
  all.push(part.cases);
  for (const [k, v] of part.mine) (shapes[k] ??= []).push(v);
}
const dot = (w: number[], x: Float64Array) => {
  let u = 0;
  for (let i = 0; i < x.length; i++) u += w[i]! * x[i]!;
  return 1 / (1 + Math.exp(-u));
};
/** The plain guess it has to beat: every role's usual rate, for a spell of that length. */
const plain = (x: Float64Array) =>
  Float64Array.from([1, x[LOOKS.indexOf("length of the spell")]!, ...x.slice(LOOKS.length)]);
const fitted = await Promise.all(
  KINDS.map(async (kind, k) => {
    const y = (l: Case[]) => Uint8Array.from(l, (c) => (c.kind === k ? 1 : 0));
    let mine = 0,
      base = 0,
      n = 0;
    const ps: [number, number][] = [];
    for (let out = 0; out < all.length; out++) {
      const train = all.flatMap((l, i) => (i === out ? [] : l)),
        t = y(train),
        w = logit(
          train.map((c) => c.x),
          t,
        ),
        b = logit(
          train.map((c) => plain(c.x)),
          t,
        );
      for (const c of all[out]!) {
        const hit = c.kind === k,
          p = dot(w, c.x),
          q = dot(b, plain(c.x));
        mine -= Math.log(hit ? p : 1 - p);
        base -= Math.log(hit ? q : 1 - q);
        n++;
        ps.push([p, hit ? 1 : 0]);
      }
    }
    ps.sort((a, b) => a[0] - b[0]);
    let rank = 0,
      hits = 0;
    ps.forEach(([, h], i) => {
      if (h) {
        rank += i + 1;
        hits++;
      }
    });
    const auc = (rank - (hits * (hits + 1)) / 2) / (hits * (n - hits)),
      full = all.flat();
    return {
      kind,
      weights: logit(
        full.map((c) => c.x),
        y(full),
      ).map((v) => Math.round(v * 1e4) / 1e4),
      test: {
        runs: hits,
        "log loss": +(mine / n).toFixed(5),
        "log loss of the usual rate": +(base / n).toFixed(5),
        "ranks a real run above a man who stayed": +auc.toFixed(3),
      },
    };
  }),
);
/** At most forty real runs of each kind, evenly spread by how far forward they went: metres forward, metres outward, seconds, seconds after the ball arrived. */
const kept = Object.fromEntries(
  Object.entries(shapes).map(([k, l]) => {
    l.sort((a, b) => a[0]! - b[0]!);
    return [k, l.length <= 40 ? l : Array.from({ length: 40 }, (_, i) => l[Math.floor(((i + 0.5) / 40) * l.length)]!)];
  }),
);
await Bun.write(
  join(import.meta.dir, "../../data/runs.json"),
  JSON.stringify({
    basis: `${spells} spells on the ball and ${all.flat().filter((c) => c.kind >= 0).length} runs, 6 A-League matches of 2024/25, SkillCorner open data (MIT). Each match was tested with weights fitted on the other five.`,
    looks: [...LOOKS, ...GROUPS],
    weights: Object.fromEntries(fitted.map((f) => [f.kind, f.weights])),
    test: Object.fromEntries(fitted.map((f) => [f.kind, f.test])),
    runs: kept,
  }),
);
console.log(spells, "spells", all.flat().length, "choices");
for (const f of fitted) {
  console.log(f.kind, JSON.stringify(f.test));
  console.log("  ", LOOKS.map((n, i) => `${n} ${f.weights[i]!.toFixed(2)}`).join(" | "));
}
