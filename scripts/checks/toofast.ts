// No ball faster than a man can kick it, none that jumps, and nobody who moves faster than legs go. toofast.ts <ids>
import { stage } from "./stagelib.ts";
const WHAT = (o: string) => (o === "shot" ? 36 : o === "punt" || o === "high" ? 32 : 26); // m/s: the hardest shots of a season are near 36
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    A = M.acts as any[],
    bad: string[] = [];
  let top: Record<string, number> = {};
  A.forEach((a, k) => {
    if (a.who < 0 || a.out === "none") return;
    const p = M.ballOnly(a.free + 0.01),
      q = M.ballOnly(a.free + 0.03),
      v = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 0.02;
    top[a.out] = Math.max(top[a.out] ?? 0, v);
    if (v > WHAT(a.out)) {
      const n = A[k + 1];
      bad.push(
        `${a.free.toFixed(1)}s ${a.by}>${a.out} ${v.toFixed(0)} m/s to ${n?.by} ${n ? (n.recv - a.free).toFixed(2) : ""} s away`,
      );
    }
  });
  let jump = 0,
    first = "";
  const jumps = M.jumps as number[];
  for (let t = 1; t < M.total - 1; t += 1 / 60) {
    if (jumps.some((j) => Math.abs(j - t) < 0.04)) continue;
    const p = M.ballOnly(t),
      q = M.ballOnly(t + 1 / 60),
      v = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) * 60;
    if (v > 37) {
      jump++;
      first ||= t.toFixed(2);
    }
  }
  let legs = 0;
  for (let t = 1; t < M.total - 1; t += 0.2)
    for (let i = 0; i < 22; i++) {
      const m = M.look(t, i),
        v = Math.hypot(m.vx, m.vz);
      if (v > legs) legs = v;
    }
  console.log(
    `${id}: hardest ${Object.entries(top)
      .map(([o, v]) => `${o} ${v.toFixed(0)}`)
      .join(
        ", ",
      )} m/s; too fast ${bad.length}; frames over 37 m/s ${jump}${first ? ` (first ${first})` : ""}; fastest man ${legs.toFixed(1)} m/s`,
  );
  bad.slice(0, 6).forEach((b) => console.log("   " + b));
}
