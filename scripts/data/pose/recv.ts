// Which way real players face when the ball comes to them, by place. Hips against the way to the other goal; 0 = facing it, 180 = back to it.
const ROOT = new URL("../../../", import.meta.url).pathname,
  OUT = (process.env.POSE ?? ROOT + "data/processed/pose") + "/";
const D = ROOT + "data/raw/tracking/skillcorner";
import { matches } from "../../../scripts/data/lib/tracking.ts";
import { PLACE } from "../../../assets/footballer/bearing.ts";
const m = (await matches()).find((x) => x.id === "1925299")!,
  f = new Float32Array(await Bun.file(OUT + "pose.f32").arrayBuffer());
type P = { id: number; hip: number; x: number; y: number };
const F = new Map<number, P[]>();
const times: number[] = [];
for (let i = 0; i < f.length;) {
  const n = f[i + 6]!,
    l: P[] = [];
  for (let k = 0; k < n; k++) {
    const o = i + 7 + k * 55 + 1,
      g = (j: number, c: number) => f[o + j * 3 + c]!;
    const lx = g(10, 0),
      ly = g(10, 1),
      rx = g(11, 0),
      ry = g(11, 1);
    l.push({ id: f[o - 1]!, hip: Math.atan2(ry - ly, rx - lx) + Math.PI / 2, x: (lx + rx) / 2, y: (ly + ry) / 2 });
  }
  F.set(f[i]!, l);
  times.push(f[i]!);
  i += 7 + n * 55;
}
console.log("pose frames", times[0], times.at(-1), "step", times[1]! - times[0]!);
const ev = m.rows.filter((r) => r.event_type === "player_possession");
console.log("event frames", ev[0]!.frame_start, ev.at(-1)!.frame_end);
const step = +(process.argv[2] ?? 1),
  acc: Record<string, number[][]> = {},
  wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)),
  OFF = [-0.8, -0.4, 0, 0.4, 0.8, 1.2, 1.6];
for (const r of ev) {
  if (r.one_touch === "True" || +r.duration! < 0.8 || r.start_type !== "pass_reception") continue;
  const g = PLACE[r.player_position!] ?? "?",
    s = r.attacking_side === "left_to_right" ? 0 : Math.PI;
  const k = `${g}${+r.separation_start! < 3 ? " tight" : " free"}`,
    row = (acc[k] ??= OFF.map(() => []));
  OFF.forEach((o, i) => {
    if (o > +r.duration! + 0.05) return;
    const fr = F.get(Math.round((+r.frame_start! + o * 10) * step)),
      p = fr?.find((q) => q.id === +r.player_id!);
    if (p && Number.isFinite(p.hip)) row[i]!.push((Math.abs(wrap(p.hip - s)) * 180) / Math.PI);
  });
}
const med = (l: number[]) => {
  l.sort((a, b) => a - b);
  return l.length ? l[l.length >> 1]!.toFixed(0) : "-";
};
for (const k of Object.keys(acc).sort())
  console.log(k.padEnd(10), String(acc[k]![2]!.length).padStart(4), acc[k]!.map((l) => med(l).padStart(5)).join(""));
