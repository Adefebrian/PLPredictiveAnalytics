// How a real keeper stands and goes down around 30 shots (SkillCorner body pose, match 1925299).
const ROOT = new URL("../../../", import.meta.url).pathname,
  OUT = (process.env.POSE ?? ROOT + "data/processed/pose") + "/";
import { matches } from "../../../scripts/data/lib/tracking.ts";
const m = (await matches()).find((x) => x.id === "1925299")!,
  f = new Float32Array(await Bun.file(OUT + "pose.f32").arrayBuffer()),
  roles = new Map(
    ((await Bun.file(ROOT + "data/raw/tracking/skillcorner/1925299_match.json").json()) as any).players.map(
      (p: any) => [p.id, { role: p.player_role.acronym, team: p.team_id }],
    ),
  );
type Fr = { b: number[]; l: Map<number, number> };
const F = new Map<number, Fr>();
for (let i = 0; i < f.length;) {
  const n = f[i + 6]!,
    l = new Map<number, number>();
  for (let k = 0; k < n; k++) l.set(f[i + 7 + k * 55]!, i + 7 + k * 55 + 1);
  F.set(f[i]!, { b: [f[i + 2]!, f[i + 3]!, f[i + 4]!], l });
  i += 7 + n * 55;
}
const J = (o: number, k: number) => [f[o + k * 3]!, f[o + k * 3 + 1]!, f[o + k * 3 + 2]!],
  sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]!),
  L = (a: number[]) => Math.hypot(...a),
  dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0),
  ang = (a: number[], b: number[]) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (L(a) * L(b))))) * 180) / Math.PI,
  mid = (a: number[], b: number[]) => a.map((v, i) => (v + b[i]!) / 2);
const pose = (o: number) => {
  const neck = J(o, 0),
    lH = J(o, 10),
    rH = J(o, 11),
    lK = J(o, 12),
    rK = J(o, 13),
    lA = J(o, 14),
    rA = J(o, 15),
    hip = mid(lH, rH),
    t = sub(neck, hip),
    hx = lH[0]! - rH[0]!,
    hy = lH[1]! - rH[1]!,
    hl = Math.hypot(hx, hy) || 1,
    fw = [hy / hl, -hx / hl],
    sd = [hx / hl, hy / hl];
  const hands = [J(o, 8), J(o, 9)];
  return {
    x: hip[0]!,
    y: hip[1]!,
    hip: hip[2]! - Math.min(lA[2]!, rA[2]!),
    hipz: hip[2]!,
    tilt: ang(t, [0, 0, 1]),
    lean: (Math.atan2(t[0]! * fw[0]! + t[1]! * fw[1]!, t[2]!) * 180) / Math.PI,
    side: (Math.atan2(t[0]! * sd[0]! + t[1]! * sd[1]!, t[2]!) * 180) / Math.PI,
    knee: 180 - (ang(sub(lH, lK), sub(lA, lK)) + ang(sub(rH, rK), sub(rA, rK))) / 2,
    wide: Math.abs((lA[0]! - rA[0]!) * sd[0]! + (lA[1]! - rA[1]!) * sd[1]!),
    hands: (hands[0]![2]! + hands[1]![2]!) / 2 - Math.min(lA[2]!, rA[2]!),
    front:
      ((hands[0]![0]! + hands[1]![0]!) / 2 - hip[0]!) * fw[0]! +
      ((hands[0]![1]! + hands[1]![1]!) / 2 - hip[1]!) * fw[1]!,
    apart: L(sub(hands[0]!, hands[1]!)),
    elbow:
      180 - (ang(sub(J(o, 4), J(o, 6)), sub(J(o, 8), J(o, 6))) + ang(sub(J(o, 5), J(o, 7)), sub(J(o, 9), J(o, 7)))) / 2,
  };
};
const shots = m.rows.filter((r) => r.end_type === "shot" && r.event_type === "player_possession");
const T = [-1.2, -0.8, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8, 1, 1.4],
  K = ["knee", "hip", "lean", "wide", "hands", "front", "apart", "elbow", "tilt"] as const,
  acc = T.map(() => Object.fromEntries(K.map((k) => [k, [] as number[]])) as Record<string, number[]>);
const dives: string[] = [];
for (const r of shots) {
  const t0 = Math.round(+r.frame_end! * 2.5),
    g = [...(F.get(t0)?.l.keys() ?? [])].find((id) => {
      const w = roles.get(id) as any;
      return w?.role === "GK" && w.team !== +r.team_id!;
    });
  if (!g) continue;
  T.forEach((d, i) => {
    const o = F.get(t0 + Math.round(d * 25))?.l.get(g);
    if (o === undefined) return;
    const p = pose(o) as any;
    for (const k of K) if (Number.isFinite(p[k])) acc[i]![k]!.push(p[k]);
  });
  let low = 9,
    tilt = 0,
    fast = 0,
    when = 0;
  const path: string[] = [];
  for (let d = 0; d < 45; d++) {
    const o = F.get(t0 + d)?.l.get(g),
      q = F.get(t0 + d + 4)?.l.get(g);
    if (o === undefined || q === undefined) continue;
    const a = pose(o),
      b = pose(q),
      v = Math.hypot(b.x - a.x, b.y - a.y) / 0.16;
    if (a.tilt > tilt) {
      tilt = a.tilt;
      when = d / 25;
    }
    low = Math.min(low, a.hipz);
    fast = Math.max(fast, v);
    if (d % 3 === 0)
      path.push(
        `${(d / 25).toFixed(2)}s v${v.toFixed(1)} hip${a.hipz.toFixed(2)} knee${a.knee.toFixed(0)} side${a.side.toFixed(0)} hand${a.hands.toFixed(1)}`,
      );
  }
  if (tilt > 48)
    dives.push(
      `${r.frame_end} ${r.player_name} tilt ${tilt.toFixed(0)} at ${when.toFixed(2)} s, hips down to ${low.toFixed(2)}, fastest ${fast.toFixed(1)} m/s\n   ${path.join(" | ")}`,
    );
}
const med = (l: number[]) => {
  l.sort((a, b) => a - b);
  return l[l.length >> 1] ?? NaN;
};
console.log("t".padEnd(6), "n".padStart(4), ...K.map((k) => k.padStart(7)));
T.forEach((d, i) =>
  console.log(
    String(d).padEnd(6),
    String(acc[i]!.knee!.length).padStart(4),
    ...K.map((k) =>
      med(acc[i]![k]!)
        .toFixed(["knee", "lean", "tilt", "elbow"].includes(k) ? 0 : 2)
        .padStart(7),
    ),
  ),
);
console.log(dives.length, "dives\n" + dives.slice(0, 5).join("\n"));
