/**
 * Where each position really stands, learned from real tracking: six matches of SkillCorner's open data (A-League
 * 2024/25, 10 pictures a second, MIT licence).
 *
 *   bun scripts/data/shapes.ts      writes data/shapes.json
 *
 * For every role, with the ball and without it, a smooth function of where the ball is gives the place a man takes up.
 * It is tested on matches left out of the fit, against the hand-written rule the animation used before. The same pass
 * measures how far men stray from that place and for how long, how fast each role moves, and what sides really look
 * like when a corner or a free kick is struck.
 */
import { join, resolve } from "node:path";
import { readdirSync } from "node:fs";
const ROOT = resolve(import.meta.dir, "../.."),
  RAW = join(ROOT, "data/raw/tracking/skillcorner"),
  PART = process.argv[2],
  EVERY = 3;
type Row = { r: string; own: number; u: number; v: number; x: number; y: number };
const fx = (u: number, v: number) => [1, u, u * u, u * u * u, v * v, u * v * v],
  fy = (u: number, v: number) => [1, u, v, u * v, u * u, v * v * v, u * u * v];

if (PART) {
  // one match, in a process of its own
  const m = (await Bun.file(join(RAW, `${PART}_match.json`)).json()) as any,
    who = new Map<number, { r: string; home: boolean }>(
      m.players.map((p: any) => [p.id, { r: p.player_role.acronym, home: p.team_id === m.home_team.id }]),
    );
  const rows: Row[] = [],
    pace: Record<string, number[]> = {},
    stray: Record<string, number[][]> = {},
    past = new Map<number, { t: number; x: number; y: number }>(),
    dead: any[] = [];
  const text = await Bun.file(join(RAW, `${PART}_dynamic_events.csv`)).text(),
    lines = text.split("\n"),
    H = lines[0]!.split(","),
    at = (n: string) => H.indexOf(n),
    starts = new Map<number, { kind: string; team: string }>();
  for (const l of lines.slice(1)) {
    const c = l.split(","),
      k = c[at("start_type")] ?? "";
    if (c[at("event_type")] === "player_possession" && /corner|free_kick|goal_kick/.test(k))
      starts.set(Number(c[at("frame_start")]), { kind: k, team: c[at("team_id")]! });
  }
  const near = [...starts.keys()].sort((a, b) => a - b);
  let n = 0,
    buffer = "";
  const dec = new TextDecoder(),
    wanted = new Set(near.flatMap((f) => [f - 12, f - 6]));
  const line = (l: string) => {
    const no = n++;
    if (no % EVERY && !wanted.has(no)) return;
    if (l.includes('"player_data": []')) return;
    const f = JSON.parse(l),
      b = f.ball_data,
      g = f.possession?.group,
      per = f.period;
    if (b.x === null || !per) return;
    const t = no / 10,
      dir = (home: boolean) => ((m.home_team_side[per - 1] === "left_to_right") === home ? 1 : -1);
    if (wanted.has(no)) {
      const s = near.find((x) => x - 12 === no || x - 6 === no)!,
        e = starts.get(s)!,
        side = Number(e.team) === m.home_team.id,
        d = dir(side);
      dead.push({
        kind: e.kind,
        frame: s,
        ball: [b.x * d, b.y * d],
        for: f.player_data
          .filter((p: any) => who.get(p.player_id)?.home === side)
          .map((p: any) => [p.x * d, p.y * d, who.get(p.player_id)!.r]),
        against: f.player_data
          .filter((p: any) => who.get(p.player_id)?.home === !side)
          .map((p: any) => [p.x * d, p.y * d, who.get(p.player_id)!.r]),
      });
    }
    for (const p of f.player_data) {
      const w = who.get(p.player_id);
      if (!w || w.r === "SUB") continue;
      const d = dir(w.home),
        x = p.x * d,
        y = p.y * d,
        was = past.get(p.player_id);
      if (was && t - was.t < 0.45) {
        const v = Math.hypot(x - was.x, y - was.y) / (t - was.t);
        if (v < 10.5) (pace[w.r] ??= []).push(v);
      }
      past.set(p.player_id, { t, x, y });
      if (g && no % (EVERY * 2) === 0) {
        const own = (g === "home team") === w.home ? 1 : 0;
        rows.push({ r: w.r, own, u: (b.x * d) / 52.5, v: (b.y * d) / 34, x, y });
        (stray[`${p.player_id}`] ??= []).push([t, rows.length - 1]);
      }
    }
  };
  for await (const chunk of Bun.file(join(RAW, `${PART}_tracking_extrapolated.jsonl`)).stream()) {
    buffer += dec.decode(chunk, { stream: true });
    let i = 0,
      j;
    while ((j = buffer.indexOf("\n", i)) >= 0) {
      line(buffer.slice(i, j));
      i = j + 1;
    }
    buffer = buffer.slice(i);
  }
  const few = (v: number[]) => {
    v.sort((a, b) => a - b);
    return Array.from({ length: 101 }, (_, i) => +v[Math.floor((i / 100) * (v.length - 1))]!.toFixed(2));
  };
  await Bun.write(
    join(RAW, `${PART}.shapes.json`),
    JSON.stringify({
      rows: rows.map((r) => [r.r, r.own, +r.u.toFixed(3), +r.v.toFixed(3), +r.x.toFixed(2), +r.y.toFixed(2)]),
      stray: Object.values(stray),
      pace: Object.fromEntries(Object.entries(pace).map(([k, v]) => [k, few(v)])),
      dead,
    }),
  );
  process.exit(0);
}

const ids = readdirSync(RAW)
  .filter((f) => f.endsWith("_tracking_extrapolated.jsonl"))
  .map((f) => f.split("_")[0]!);
const queue = ids.filter((id) => process.env.AGAIN || !Bun.file(join(RAW, `${id}.shapes.json`)).size);
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await Bun.$`bun ${import.meta.path} ${id}`;
  }),
);
const parts = await Promise.all(
  ids.map(
    async (id) =>
      (await Bun.file(join(RAW, `${id}.shapes.json`)).json()) as {
        rows: [string, number, number, number, number, number][];
        stray: number[][][];
        pace: Record<string, number[]>;
        dead: any[];
      },
  ),
);
/** Left and right are mirror images, so both sides of a pair teach the same function. */
const twin: Record<string, string> = { RCB: "LCB", RB: "LB", RWB: "LWB", RDM: "LDM", RM: "LM", RW: "LW", RF: "LF" },
  fold = (r: Row): Row => (twin[r.r] ? { ...r, r: twin[r.r]!, v: -r.v, y: -r.y } : r);
const solve = (A: number[][], b: number[]) => {
  const n = b.length,
    M = A.map((r, i) => [...r, b[i]!]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(M[j]![i]!) > Math.abs(M[p]![i]!)) p = j;
    [M[i], M[p]] = [M[p]!, M[i]!];
    for (let j = 0; j < n; j++)
      if (j !== i) {
        const f = M[j]![i]! / M[i]![i]!;
        for (let k = i; k <= n; k++) M[j]![k]! -= f * M[i]![k]!;
      }
  }
  return M.map((r, i) => r[n]! / r[i]!);
};
const fit = (R: Row[], f: typeof fx, k: "x" | "y") => {
  const n = f(0, 0).length,
    A = Array.from({ length: n }, () => Array(n).fill(0)),
    b = Array(n).fill(0);
  for (const r of R) {
    const h = f(r.u, r.v);
    for (let i = 0; i < n; i++) {
      b[i] += h[i]! * r[k];
      for (let j = 0; j < n; j++) A[i]![j] += h[i]! * h[j]!;
    }
  }
  for (let i = 1; i < n; i++) A[i]![i] += R.length * 0.002;
  return solve(A, b);
};
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0),
  all = parts.map((p) => p.rows.map(([r, own, u, v, x, y]) => fold({ r, own, u, v, x, y }))),
  roles = [...new Set(all.flat().map((r) => r.r))].sort();
const learn = (R: Row[]) =>
  Object.fromEntries(
    roles.map((r) => [
      r,
      [0, 1].map((own) => {
        const s = R.filter((q) => q.r === r && q.own === own);
        return s.length < 200 ? null : { x: fit(s, fx, "x"), y: fit(s, fy, "y"), n: s.length };
      }),
    ]),
  );
/* the rule the animation used until now, for the same roles, attacking right with the left side at y > 0 */
const OLD: Record<string, [number, number, string]> = {
    GK: [4, 34, "K"],
    LCB: [23, 42, "D"],
    LB: [29, 59, "D"],
    LDM: [46, 52, "M"],
    LM: [46, 52, "M"],
    DM: [41, 34, "M"],
    LW: [66, 57, "F"],
    CF: [70, 34, "F"],
  },
  cl = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)),
  mix = (a: number, b: number, t: number) => a + (b - a) * t;
const old = (r: string, own: number, u: number, v: number) => {
  const s = OLD[r];
  if (!s) return null;
  const bx = u * 52.5 + 52.5,
    by = v * 34 + 34;
  if (r === "GK") return [3.6 + cl(bx - 30, 0, 60) * 0.12 - 52.5, (by - 34) * 0.16];
  const line = s[2] === "D" ? 0 : s[2] === "M" ? 2 : 4,
    x = cl(
      s[0] + (bx - 52.5) * mix(0.6, 0.52, own) + own * (4 + line) - (1 - own) * line,
      7,
      s[2] === "F" ? 97 : s[2] === "M" ? 91 : 71,
    ),
    y = (s[1] - 34) * mix(0.62, 0.92, own) + (by - 34) * mix(0.42, 0.2, own);
  return [x - 52.5, y];
};
const miss: Record<string, { now: number[]; was: number[]; flat: number[] }> = {};
all.forEach((test, k) => {
  const M = learn(all.filter((_, i) => i !== k).flat());
  for (const r of roles)
    for (const own of [0, 1]) {
      const m = M[r]![own],
        T = test.filter((q) => q.r === r && q.own === own);
      if (!m || !T.length) continue;
      const e = (miss[r] ??= { now: [], was: [], flat: [] }),
        mx = T.reduce((s, q) => s + q.x, 0) / T.length,
        my = T.reduce((s, q) => s + q.y, 0) / T.length;
      for (const q of T) {
        e.now.push((dot(m.x, fx(q.u, q.v)) - q.x) ** 2 + (dot(m.y, fy(q.u, q.v)) - q.y) ** 2);
        const o = old(r, own, q.u, q.v);
        if (o) e.was.push((o[0]! - q.x) ** 2 + (o[1]! - q.y) ** 2);
        e.flat.push((mx - q.x) ** 2 + (my - q.y) ** 2);
      }
    }
});
const rms = (v: number[]) => (v.length ? Math.sqrt(v.reduce((a, b) => a + b, 0) / v.length) : NaN);
console.log(
  "distance from the real place, on matches left out (metres)\nrole     learned  hand-written  standing still",
);
for (const r of roles)
  if (miss[r])
    console.log(
      r.padEnd(6),
      rms(miss[r]!.now).toFixed(1).padStart(8),
      rms(miss[r]!.was).toFixed(1).padStart(12),
      rms(miss[r]!.flat).toFixed(1).padStart(12),
    );
const both = roles.filter((r) => miss[r]?.was.length);
console.log(
  "all these together",
  rms(both.flatMap((r) => miss[r]!.now)).toFixed(2),
  "against",
  rms(both.flatMap((r) => miss[r]!.was)).toFixed(2),
);
/* how far men stray from the learned place, and how long it lasts */
const M = learn(all.flat()),
  off: number[][] = [[], []],
  lag: Record<number, [number, number]> = {};
parts.forEach((p, k) =>
  p.stray.forEach((s) => {
    const e = s.map(([t, i]) => {
      const q = all[k]![i!]!,
        m = M[q.r]![q.own];
      return m ? [t!, q.x - dot(m.x, fx(q.u, q.v)), q.y - dot(m.y, fy(q.u, q.v))] : null;
    });
    e.forEach((a, i) => {
      if (!a) return;
      off[0]!.push(a[1]!);
      off[1]!.push(a[2]!);
      for (const h of [3, 8, 17, 33]) {
        const b = e[i + h];
        if (b && Math.abs(b[0]! - a[0]! - h * 0.6) < 0.3) {
          const l = (lag[h] ??= [0, 0]);
          l[0] += a[1]! * b[1]! + a[2]! * b[2]!;
          l[1] += a[1]! ** 2 + a[2]! ** 2;
        }
      }
    });
  }),
);
console.log(
  "strays by",
  rms(off[0]!.map((v) => v * v)).toFixed(1),
  "m along and",
  rms(off[1]!.map((v) => v * v)).toFixed(1),
  "m across; still there after",
  Object.entries(lag)
    .map(([h, [a, b]]) => `${(+h * 0.6).toFixed(0)} s ${(a / b).toFixed(2)}`)
    .join(", "),
);
const paces: Record<string, number[][]> = {};
for (const p of parts) for (const [r, v] of Object.entries(p.pace)) (paces[twin[r] ?? r] ??= []).push(v);
const pace = Object.fromEntries(
  Object.entries(paces).map(([r, v]) => [
    r,
    v[0]!.map((_, i) => +(v.reduce((s, q) => s + q[i]!, 0) / v.length).toFixed(2)),
  ]),
);
console.log(
  "speed m/s, median / one in ten faster / one in a hundred faster:",
  Object.entries(pace)
    .map(([r, v]) => `${r} ${v[50]} ${v[90]} ${v[99]}`)
    .join(" | "),
);
/* dead balls: who stands where when the ball is struck */
const dead = parts.flatMap((p) => p.dead),
  kinds = [...new Set(dead.map((d) => d.kind))];
console.log("dead balls", kinds.map((k) => `${k} ${dead.filter((d) => d.kind === k).length / 2}`).join(", "));
await Bun.write(
  join(ROOT, "data/shapes.json"),
  JSON.stringify({
    basis: "Six A-League matches of 2024/25, SkillCorner open data (MIT).",
    roles: Object.fromEntries(
      roles
        .filter((r) => M[r]![0] && M[r]![1])
        .map((r) => [r, M[r]!.map((m) => ({ x: m!.x.map((v) => +v.toFixed(3)), y: m!.y.map((v) => +v.toFixed(3)) }))]),
    ),
    stray: { along: +rms(off[0]!.map((v) => v * v)).toFixed(2), across: +rms(off[1]!.map((v) => v * v)).toFixed(2) },
    pace,
  }),
);
await Bun.write(join(RAW, "dead.json"), JSON.stringify(dead));
