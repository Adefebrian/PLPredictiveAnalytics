// What the ball does around a moment where it moves too fast: jumps.ts <id> <time>
import { stage } from "./stagelib.ts";
const [id, at] = process.argv.slice(2),
  { M } = (await stage(id!)) as any,
  A = M.acts as any[],
  t0 = +at!,
  k = A.findLastIndex((a) => a.recv <= t0);
for (let j = k - 2; j <= k + 2; j++) {
  const a = A[j];
  if (a)
    console.log(
      j,
      "who",
      a.who,
      a.by,
      a.out,
      "recv",
      a.recv.toFixed(2),
      "free",
      a.free.toFixed(2),
      "a",
      [a.a.x, a.a.y, a.a.z].map((v: number) => v.toFixed(1)).join(),
      "b",
      [a.b.x, a.b.y, a.b.z].map((v: number) => v.toFixed(1)).join(),
      "land",
      a.land ? `${a.land.x.toFixed(1)},${a.land.z.toFixed(1)}` : "-",
    );
}
let l: any = null;
for (let t = t0 - 0.06; t < t0 + 0.12; t += 1 / 60) {
  const p = M.ballOnly(t);
  console.log(
    t.toFixed(3),
    p.x.toFixed(2),
    p.y.toFixed(2),
    p.z.toFixed(2),
    l ? (Math.hypot(p.x - l.x, p.y - l.y, p.z - l.z) * 60).toFixed(0) + " m/s" : "",
  );
  l = p;
}
console.log(
  "new balls near",
  (M.jumps as number[])
    .filter((j) => Math.abs(j - t0) < 1)
    .map((j) => j.toFixed(3))
    .join(" "),
);
