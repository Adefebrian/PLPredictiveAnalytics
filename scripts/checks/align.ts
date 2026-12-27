// Does the ball only change its way where a body touches it? align.ts <id> [from] [to] [list]
// The bodies are the ones the page draws: same orders, same rig. Every sudden change in the ball's speed must have a foot, head, hand, post or bounce behind it.
import { stage } from "./stagelib.ts";
const root = new URL("../../", import.meta.url).pathname,
  { readFootballer, createRig } = await import(root + "assets/footballer/rig.ts"),
  { createOrders } = await import(root + "docs/design/night/orders.ts");
const [id = "2645363", from = "10", to = "190", list = "0"] = process.argv.slice(2),
  { M } = (await stage(id)) as any,
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer()),
  rig = createRig(f),
  I = rig.id,
  order = createOrders(M);
const phys = (await Bun.file(root + "data/physique.json").json()) as any[],
  left = (n: string) => phys.find((p) => (p.player ?? p.name) === n)?.foot === "left";
const men = Array.from({ length: 22 }, (_, i) => rig.create(i + 1, 1, left(M.nameAt(i, 0)))),
  H = 1 / 60,
  R = 0.11,
  wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x)),
  q = (v: number[], p: number) => {
    v.sort((a, b) => a - b);
    return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))]! : NaN;
  },
  n2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "-");
type P = [number, number, number];
const seg = (b: P, a: P, c: P) => {
  const d = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
    l = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 || 1,
    u = Math.min(1, Math.max(0, ((b[0] - a[0]) * d[0]! + (b[1] - a[1]) * d[1]! + (b[2] - a[2]) * d[2]!) / l));
  return Math.hypot(b[0] - a[0] - d[0]! * u, b[1] - a[1] - d[1]! * u, b[2] - a[2] - d[2]! * u);
};
const LIMBS = [
  ["L_Foot", "L_Toe0", 0.045, "foot"],
  ["R_Foot", "R_Toe0", 0.045, "foot"],
  ["L_Calf", "L_Foot", 0.05, "shin"],
  ["R_Calf", "R_Foot", 0.05, "shin"],
  ["L_Thigh", "L_Calf", 0.075, "thigh"],
  ["R_Thigh", "R_Calf", 0.075, "thigh"],
  ["Head", "Head", 0.12, "head"],
  ["Spine1", "Neck", 0.15, "chest"],
  ["L_Forearm", "L_Hand", 0.05, "hand"],
  ["R_Forearm", "R_Hand", 0.05, "hand"],
] as const;
const at = (s: any, n: string): P => {
  const k = I[n] * 3;
  return [s.now[k], s.now[k + 1], s.now[k + 2]];
};
/** How far the nearest part of a man is from the skin of the ball. */
const touchOf = (s: any, b: P) => {
  let best = 9,
    part = "";
  for (const [a, c, r, name] of LIMBS) {
    const d = seg(b, at(s, a), at(s, c)) - R - r;
    if (d < best) {
      best = d;
      part = name;
    }
  }
  return { gap: best, part };
};
type Row = {
  t: number;
  what: string;
  gap: number;
  part: string;
  dv: number;
  who: number;
  v: number;
  turn: number;
  step: number;
};
const rows: Row[] = [];
let inside = 0,
  near = 0,
  frames = 0;
const ownGap: number[] = [];
let prev: P[] = [];
const acts = M.acts as any[],
  kindAt = (t: number) => {
    for (const a of acts) {
      if (Math.abs(t - a.free) < 0.035 && a.who >= 0) return ["leaves: " + a.out, a.who];
      if (Math.abs(t - a.recv) < 0.035 && a.who >= 0) return ["arrives: " + a.by, a.who];
    }
    const a = acts.findLast((x) => x.recv <= t);
    return a && t < a.free && a.who >= 0
      ? [a.by === "feet" ? "dribble touch" : "held: " + a.by, a.who]
      : ["on its own", -1];
  };
let jumpT = new Set((M.jumps as number[]).map((t) => Math.round(t * 60)));
for (let k = Math.round(+from * 60); k < Math.min(+to, M.total - 1) * 60; k++) {
  const t = k * H,
    m = M.at(t),
    b: P = [m.ball.x, m.ball.y, m.ball.z];
  frames++;
  for (let i = 0; i < 22; i++) {
    const p = m.men[i];
    men[i].update({
      x: p.x,
      z: p.z,
      vx: p.vx,
      vz: p.vz,
      ball: m.ball,
      ...order(i, t, m, p),
      dt: H,
      snap: k === Math.round(+from * 60),
    });
  }
  const w = m.holder;
  if (w >= 0) {
    const g = touchOf(men[w].state, b);
    if (g.gap < -0.03) inside++;
    ownGap.push(g.gap);
    near++;
  }
  prev.push(b);
  if (prev.length > 3) prev.shift();
  if (prev.length === 3 && !jumpT.has(k) && !jumpT.has(k - 1)) {
    // the ball's speed before and after the middle one of three frames
    const [a, c, d] = prev as [P, P, P],
      v0 = [(c[0] - a[0]) * 60, (c[2] - a[2]) * 60],
      v1 = [(d[0] - c[0]) * 60, (d[2] - c[2]) * 60],
      dv = Math.hypot(v1[0]! - v0[0]!, v1[1]! - v0[1]!),
      bounce = c[1] < R + 0.05 && Math.abs(d[1] - 2 * c[1] + a[1]) * 60 > 0.5,
      edge = Math.abs(c[0]) > 51.5 || Math.abs(c[2]) > 37;
    if (dv > (bounce ? 5 : 0.9) && !edge) {
      let best = { gap: 9, part: "" },
        who = -1;
      for (let i = 0; i < 22; i++) {
        const s = men[i].state;
        if (Math.hypot(s.x - c[0], s.z - c[2]) > 3) continue;
        const g = touchOf(s, c);
        if (g.gap < best.gap) {
          best = g;
          who = i;
        }
      }
      const [what, w2] = kindAt(t - H) as [string, number],
        last = rows.at(-1);
      if (last && t - H - last.t < 0.07) {
        if (dv > last.dv) {
          rows.pop();
        } else continue;
      }
      const s = who >= 0 ? men[who].state : null;
      rows.push({
        t: t - H,
        what,
        ...best,
        dv,
        who: w2 >= 0 ? w2 : who,
        v: s ? s.speed : 0,
        turn: s ? Math.abs(wrap(Math.atan2(v1[0]!, v1[1]!) - s.dir)) * 57.3 : 0,
        step: 0,
      });
    }
  }
}
const kinds = [...new Set(rows.map((r) => r.what))].sort(),
  min = frames / 3600;
console.log(
  `${id}: ${min.toFixed(1)} min, ${rows.length} sudden changes of the ball's speed (${(rows.length / min).toFixed(0)} a minute)`,
);
console.log(
  "what".padEnd(20),
  "n".padStart(4),
  "gap to body m p50/p90".padStart(24),
  "within 6 cm".padStart(12),
  "over 25 cm".padStart(11),
  "change m/s p50".padStart(15),
  "faces off its way p50/p90".padStart(27),
);
for (const k of [...kinds, "ALL"]) {
  const l = rows.filter((r) => k === "ALL" || r.what === k),
    g = l.map((r) => Math.max(0, r.gap));
  console.log(
    k.padEnd(20),
    String(l.length).padStart(4),
    `${n2(q(g, 0.5))}/${n2(q(g, 0.9))}`.padStart(24),
    `${((100 * g.filter((x) => x < 0.06).length) / g.length).toFixed(0)}%`.padStart(12),
    `${((100 * g.filter((x) => x > 0.25).length) / g.length).toFixed(0)}%`.padStart(11),
    n2(
      q(
        l.map((r) => r.dv),
        0.5,
      ),
    ).padStart(15),
    `${q(
      l.map((r) => r.turn),
      0.5,
    ).toFixed(0)}/${q(
      l.map((r) => r.turn),
      0.9,
    ).toFixed(0)}`.padStart(27),
  );
}
console.log(
  `ball inside the carrier's body ${((100 * inside) / near).toFixed(1)}% of the time he has it; gap to his body p10/50/90 ${[0.1, 0.5, 0.9].map((p) => n2(q(ownGap, p))).join("/")} m`,
);
if (+list)
  rows
    .sort((a, b) => b.gap - a.gap)
    .slice(0, +list)
    .forEach((r) =>
      console.log(`  ${r.t.toFixed(2)}s ${r.what} man ${r.who} gap ${n2(r.gap)} ${r.part} change ${n2(r.dv)}`),
    );
