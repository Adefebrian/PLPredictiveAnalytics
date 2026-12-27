// Take-ons in the film beside 52 real ones (SkillCorner open data): speeds, gap and how close they pass. pasts.ts <id> [times]
import { stage } from "./stagelib.ts";
import { levelAt, sidesOf, foeAt, manAt } from "../../docs/design/night/takeon.ts";
const id = process.argv[2] ?? "2645363",
  t0 = Date.now(),
  { M } = (await stage(id)) as any,
  T = [-1.5, -1, -0.5, 0, 0.5, 1],
  len = Math.hypot;
const all = M.acts.map((q: any, k: number) => ({ q, k })).filter((x: any) => x.q.past),
  seen = M.duels.filter((d: any) => d.kind === "past"),
  rows: number[][] = [],
  foes: number[][] = [],
  gaps: number[][] = [],
  side: number[] = [],
  off: number[] = [],
  lag: number[] = [];
for (const { q, k } of all) {
  const d = M.pasts.get(q);
  if (!d || d.foe < 0) continue;
  const at = (t: number, i: number) => M.look(t, i),
    v = (t: number, i: number) => {
      const p = at(t, i);
      return len(p.vx, p.vz);
    };
  if (!seen.some((s: any) => s.act === k)) continue;
  rows.push(T.map((u) => v(d.at + u, q.who)));
  foes.push(T.map((u) => v(d.at + u, d.foe)));
  gaps.push(
    T.map((u) => {
      const a = at(d.at + u, q.who),
        b = at(d.at + u, d.foe);
      return len(a.x - b.x, a.z - b.z);
    }),
  );
  let near = 9;
  for (let u = -0.6; u <= 0.6; u += 0.05) {
    const a = at(d.at + u, q.who),
      b = at(d.at + u, d.foe);
    near = Math.min(near, len(a.x - b.x, a.z - b.z));
  }
  side.push(near);
  let e = 0,
    f = 0;
  for (let u = q.recv + 0.3; u < q.free; u += 0.05) {
    const a = at(u, q.who),
      w = manAt(q, u);
    e = Math.max(e, len(a.x - w.x, a.z - w.z));
  }
  for (let u = d.at - 0.8; u < d.at + 0.3; u += 0.05) {
    const a = at(u, d.foe),
      w = foeAt(q, u);
    f = Math.max(f, len(a.x - w.x, a.z - w.z));
  }
  off.push(e);
  lag.push(f);
  if (process.argv[3])
    console.log(
      `act ${k} ${d.at.toFixed(2)} s, minute ${M.minuteAt(d.at).toFixed(1)}, ${M.nameAt(q.who, d.at)} (${M.roleAt(q.who, d.at)}) past ${M.nameAt(d.foe, d.at)}, ${q.past.trick}, near ${near.toFixed(2)} m, men ${q.who} ${d.foe}, off ${e.toFixed(2)}, he ${f.toFixed(2)}`,
    );
}
const med = (l: number[]) => {
    const s = [...l].sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)]! : NaN;
  },
  col = (l: number[][]) =>
    T.map((_, i) =>
      med(l.map((r) => r[i]!))
        .toFixed(1)
        .padStart(5),
    ).join(" ");
console.log(
  `${id}: ${all.length} planned, ${seen.length} come off, ${((Date.now() - t0) / 1000).toFixed(0)} s | tricks ${["feint", "cut", "step", "push"].map((t) => `${t} ${all.filter((x: any) => x.q.past.trick === t).length}`).join(", ")}`,
);
console.log(
  `seconds        ${T.map((t) => String(t).padStart(5)).join(" ")}\nhis speed      ${col(rows)}   real 4.8 4.4 4.2 4.2 4.9 5.3\nother's speed  ${col(foes)}   real 4.2 3.6 3.0 2.9 2.8 2.4\ngap            ${col(gaps)}   real 3.0 2.4 2.2 1.6 2.9 4.3\nnearest ${[
    ...side,
  ]
    .sort((a, b) => a - b)
    .map((x) => x.toFixed(1))
    .join(
      " ",
    )}\noff the way he ${med(off).toFixed(2)} m, the other ${med(lag).toFixed(2)} m, most ${Math.max(...off).toFixed(2)} and ${Math.max(...lag).toFixed(2)}`,
);
void levelAt;
void sidesOf;
