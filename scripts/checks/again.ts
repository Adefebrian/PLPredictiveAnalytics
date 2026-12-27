// Planned from scratch and walked again from the kept plan: is it the same match? again.ts <id>
import { stage } from "./stagelib.ts";
const id = process.argv[2]!;
process.env.FRESH = "1";
const a = (await stage(id)) as any,
  A = a.M ?? a;
delete process.env.FRESH;
const t0 = performance.now(),
  b = (await stage(id)) as any,
  B = b.M ?? b,
  ms = performance.now() - t0;
let men = 0,
  ball = 0;
for (let t = 0; t < Math.min(A.total, B.total); t += 0.25) {
  for (let i = 0; i < 22; i++) {
    const p = A.look(t, i),
      q = B.look(t, i);
    men = Math.max(men, Math.hypot(p.x - q.x, p.z - q.z));
  }
  const p = A.ballOnly(t),
    q = B.ballOnly(t);
  ball = Math.max(ball, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
}
console.log(
  id,
  "men differ by",
  men.toFixed(4),
  "m, ball",
  ball.toFixed(4),
  "m, length",
  A.total.toFixed(2),
  B.total.toFixed(2),
  "duels",
  A.duels.length,
  B.duels.length,
  `| kept plan walked in ${(ms / 1000).toFixed(1)} s`,
);
