// Is the man really at the ball when he strikes or takes it? contact.ts <ids> : every act whose man stands more than 0.9 m from the ball at that moment.
import { stage } from "./stagelib.ts";
let all = 0,
  far = 0;
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any;
  M.acts.forEach((a: any, k: number) => {
    if (a.who < 0) return;
    for (const w of ["recv", "free"] as const) {
      if (w === "free" && (a.by === "gloves" || a.out === "none")) continue;
      if (w === "recv" && a.by === "still") continue;
      const t = a[w] as number;
      if (t > M.total) continue;
      const p = M.look(t, a.who),
        b = M.ballOnly(t),
        d = Math.hypot(p.x - b.x, p.z - b.z);
      all++;
      if (
        d >
        (a.by === "gloves" || a.by === "hands"
          ? 2.2
          : /* a diving header is met a body's length in front of his boots */ a.how === "dive"
            ? 1.45
            : 1.05)
      ) {
        far++;
        const n = M.acts[k - 1];
        console.log(
          `${id} ${t.toFixed(1)}s ${Math.floor(M.minuteAt(t))}' ${w === "recv" ? "takes" : "plays"} man ${a.who} ${a.by} ${a.out} ${d.toFixed(2)} m off, spell ${(a.free - a.recv).toFixed(2)} s, before it ${n?.by} ${n?.out} by ${n?.who}`,
        );
      }
    }
  });
}
console.log(`${far} of ${all} moments with the man too far from the ball`);
