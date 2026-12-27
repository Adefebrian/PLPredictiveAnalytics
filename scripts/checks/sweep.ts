// One line for a match: laws broken, duels played out, hardest and longest pass, fastest man, and whether the ball ever moves on its own. sweep.ts <id>
import { stage } from "./stagelib.ts";
import { inspect } from "../../docs/design/night/laws.ts";
const id = process.argv[2]!,
  t0 = performance.now(),
  g = (await stage(id)) as any,
  M = g.M ?? g,
  bad = inspect(M);
let hard = 0,
  long = 0,
  fast = 0,
  wild = 0;
M.acts.forEach((q: any, k: number) => {
  const n = M.acts[k + 1];
  if (!n || !["pass", "high"].includes(q.out)) return;
  const a = M.ballOnly(q.free + 0.02),
    b = M.ballOnly(q.free + 0.04);
  hard = Math.max(hard, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * 50);
  long = Math.max(long, Math.hypot(n.b.x - q.a.x, n.b.z - q.a.z));
});
for (let t = 0; t < M.total; t += 0.1) {
  const m = M.at(t);
  for (const p of m.men) fast = Math.max(fast, Math.hypot(p.vx, p.vz));
}
let last = M.ballOnly(0);
for (let t = 1 / 60; t < M.total; t += 1 / 60) {
  const b = M.ballOnly(t),
    v = Math.hypot(b.x - last.x, b.y - last.y, b.z - last.z) * 60;
  if (v > 38 && !M.acts.some((q: any) => q.by === "new" && Math.abs(q.recv - t) < 0.1)) wild++;
  last = b;
}
console.log(
  `${id} laws ${bad.length}${bad.length ? " (" + bad.map((b: any) => `${b.law} by ${b.by.toFixed(1)}`).join(", ") + ")" : ""} | duels ${M.duels.length} | hardest pass ${hard.toFixed(0)} m/s, longest ${long.toFixed(0)} m | fastest man ${fast.toFixed(1)} m/s | frames over 38 m/s ${wild} | ${((performance.now() - t0) / 1000).toFixed(0)} s`,
);
