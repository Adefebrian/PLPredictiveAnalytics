// What a real body does, by place and by job of the moment. One match, 25 pictures a second.
const ROOT = new URL("../../../", import.meta.url).pathname,
  OUT = (process.env.POSE ?? ROOT + "data/processed/pose") + "/";
const R = ROOT + "data/raw/tracking/skillcorner",
  m = await Bun.file(`${R}/1925299_match.json`).json();
const who = new Map<number, { role: string; team: number }>();
for (const p of m.players) who.set(p.id, { role: p.player_role.acronym, team: p.team_id });
const G: Record<string, string> = {
  GK: "GK",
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
const f = new Float32Array(await Bun.file(OUT + "pose.f32").arrayBuffer());
type P = { id: number; o: number; g: string; team: number; x: number; y: number };
type Fr = { t: number; per: number; bx: number; by: number; bz: number; hold: number; l: P[] };
const F: Fr[] = [];
for (let i = 0; i < f.length;) {
  const n = f[i + 6]!,
    fr: Fr = { t: f[i]!, per: f[i + 1]!, bx: f[i + 2]!, by: f[i + 3]!, bz: f[i + 4]!, hold: f[i + 5]!, l: [] };
  for (let k = 0; k < n; k++) {
    const o = i + 7 + k * 55,
      w = who.get(f[o]!);
    if (!w) continue;
    fr.l.push({
      id: f[o]!,
      o,
      g: G[w.role] ?? "?",
      team: w.team,
      x: (f[o + 1 + 30]! + f[o + 1 + 33]!) / 2,
      y: (f[o + 1 + 31]! + f[o + 1 + 34]!) / 2,
    });
  }
  F.push(fr);
  i += 7 + n * 55;
}
const j = (o: number, k: number): [number, number, number] => [f[o + 1 + k * 3]!, f[o + 2 + k * 3]!, f[o + 3 + k * 3]!];
const sub = (a: number[], b: number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!],
  L = (a: number[]) => Math.hypot(a[0]!, a[1]!, a[2]!),
  dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!,
  ang = (a: number[], b: number[]) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (L(a) * L(b))))) * 180) / Math.PI,
  wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const acc = new Map<string, Record<string, number[]>>(),
  put = (k: string, r: Record<string, number>) => {
    const a = acc.get(k) ?? {};
    for (const [n, v] of Object.entries(r)) if (Number.isFinite(v)) (a[n] ??= []).push(v);
    acc.set(k, a);
  };
const at = new Map<number, Map<number, P>>();
F.forEach((q, i) => at.set(i, new Map(q.l.map((p) => [p.id, p]))));
for (let i = 5; i < F.length - 5; i += 3) {
  const q = F[i]!,
    A = at.get(i - 4)!,
    B = at.get(i + 4)!;
  if (F[i - 4]!.t !== q.t - 4 || F[i + 4]!.t !== q.t + 4) continue;
  const holder = q.l.find((p) => p.id === q.hold);
  for (const p of q.l) {
    const a = A.get(p.id),
      b = B.get(p.id);
    if (!a || !b) continue;
    const vx = (b.x - a.x) / 0.32,
      vy = (b.y - a.y) / 0.32,
      v = Math.hypot(vx, vy);
    if (v > 9.5) continue;
    const neck = j(p.o, 0),
      nose = j(p.o, 1),
      lE = j(p.o, 2),
      rE = j(p.o, 3),
      lS = j(p.o, 4),
      rS = j(p.o, 5),
      lEl = j(p.o, 6),
      rEl = j(p.o, 7),
      lW = j(p.o, 8),
      rW = j(p.o, 9),
      lH = j(p.o, 10),
      rH = j(p.o, 11),
      lK = j(p.o, 12),
      rK = j(p.o, 13),
      lA = j(p.o, 14),
      rA = j(p.o, 15),
      hip = [p.x, p.y, (lH[2] + rH[2]) / 2];
    // facing: square to the hips, left hip on the left (x right, y up seen from above: forward = left x up)
    const hx = lH[0] - rH[0],
      hy = lH[1] - rH[1],
      hl = Math.hypot(hx, hy);
    if (hl < 0.08) continue;
    const fx = hy / hl,
      fy = -hx / hl,
      face = Math.atan2(fy, fx),
      trunk = sub(neck, hip),
      leg = (L(sub(lH, lK)) + L(sub(lK, lA)) + L(sub(rH, rK)) + L(sub(rK, rA))) / 2;
    const sx = lS[0] - rS[0],
      sy = lS[1] - rS[1],
      shoulders = Math.atan2(-sx, sy),
      head = Math.atan2(nose[1] - (lE[1] + rE[1]) / 2, nose[0] - (lE[0] + rE[0]) / 2),
      ball = Math.atan2(q.by - p.y, q.bx - p.x),
      db = Math.hypot(q.bx - p.x, q.by - p.y),
      low = Math.min(lA[2], rA[2]);
    const r = {
      lean: (Math.atan2(trunk[0]! * fx + trunk[1]! * fy, trunk[2]!) * 180) / Math.PI,
      knee: 180 - (ang(sub(lH, lK), sub(lA, lK)) + ang(sub(rH, rK), sub(rA, rK))) / 2,
      sit: (hip[2]! - low) / leg,
      wide: Math.abs((lA[0] - rA[0]) * (hx / hl) + (lA[1] - rA[1]) * (hy / hl)),
      arms: (ang(sub(lEl, lS), sub(hip, neck)) + ang(sub(rEl, rS), sub(hip, neck))) / 2,
      elbow: 180 - (ang(sub(lS, lEl), sub(lW, lEl)) + ang(sub(rS, rEl), sub(rW, rEl))) / 2,
      hands: (lW[2] + rW[2]) / 2 - hip[2]!,
      headoff: (Math.abs(wrap(head - ball)) * 180) / Math.PI,
      faceball: (Math.abs(wrap(face - ball)) * 180) / Math.PI,
      side: v > 0.8 ? (Math.abs(wrap(face - Math.atan2(vy, vx))) * 180) / Math.PI : NaN,
      v,
      tw: (Math.abs(wrap(shoulders - face)) * 180) / Math.PI,
    };
    const band = v < 0.8 ? "still" : v < 2.5 ? "walk" : v < 4.5 ? "jog" : "run",
      foe = Math.min(...q.l.filter((o) => o.team !== p.team).map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
    if (p.g === "GK") {
      put(`GK ball ${db < 20 ? "a under 20" : db < 35 ? "b 20-35" : db < 55 ? "c 35-55" : "d over 55"} m ${band}`, r);
      continue;
    }
    if (!holder) continue;
    if (p === holder && db < 1.8) put(`carry ${p.g} ${foe < 2.5 ? "pressed" : "free"} ${band}`, r);
    else if (p.team !== holder.team) {
      const near = q.l
        .filter((o) => o.team === p.team && o.g !== "GK")
        .sort((a, b) => Math.hypot(a.x - holder.x, a.y - holder.y) - Math.hypot(b.x - holder.x, b.y - holder.y))[0];
      const d = Math.hypot(p.x - holder.x, p.y - holder.y);
      if (near === p && d < 4) put(`press ${p.g} ${band}`, r);
      else if (d > 8 && d < 30) put(`defend ${p.g} ${band}`, r);
    } else if (db > 5 && db < 35) put(`support ${p.g} ${band}`, r);
  }
}
const med = (l: number[], q = 0.5) => {
    l.sort((a, b) => a - b);
    return l[Math.floor(q * (l.length - 1))]!;
  },
  cols = ["lean", "knee", "sit", "wide", "arms", "elbow", "hands", "headoff", "faceball", "side", "tw"];
console.log("job".padEnd(30), "n".padStart(6), ...cols.map((c) => c.padStart(8)));
const O: Record<string, Record<string, number>> = {};
for (const k of [...acc.keys()].sort()) {
  const a = acc.get(k)!,
    n = a.v!.length;
  if (n < 60) continue;
  O[k] = { n, ...Object.fromEntries(cols.map((c) => [c, +(med(a[c] ?? [NaN]) ?? NaN).toFixed(3)])) };
  console.log(
    k.padEnd(30),
    String(n).padStart(6),
    ...cols.map((c) => {
      const v = O[k]![c]!;
      return (c === "sit" || c === "wide" || c === "hands" ? v.toFixed(2) : v.toFixed(0)).padStart(8);
    }),
  );
}
await Bun.write(OUT + "real.json", JSON.stringify(O));
