// each ball played along the grass: how near an opponent is to its line when it leaves the boot, and what kind of ball it is
import { stage } from "./stagelib.ts";
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    G: Record<string, number[]> = {},
    bad: string[] = [];
  M.acts.forEach((q: any, k: number) => {
    const n = M.acts[k + 1];
    if (!n || q.who < 0 || n.who < 0 || q.who < 11 !== n.who < 11 || !["pass", "high"].includes(q.out)) return;
    const m = M.at(q.free),
      A = q.b,
      B = n.a,
      L = Math.hypot(B.x - A.x, B.z - A.z);
    if (L < 4) return;
    let c = 99,
      who = -1,
      at = 0;
    m.men.forEach((p: any, i: number) => {
      if (i < 11 === q.who < 11 || m.gone[i]) return;
      const u = ((p.x - A.x) * (B.x - A.x) + (p.z - A.z) * (B.z - A.z)) / (L * L);
      if (u < 0.12 || u > 0.92) return;
      const d = Math.hypot(p.x - A.x - u * (B.x - A.x), p.z - A.z - u * (B.z - A.z));
      if (d < c) {
        c = d;
        who = i;
        at = u * L;
      }
    });
    const s = M.scenes.findIndex((s: any) => q.free <= s.end),
      last = M.scenes[s] && n === M.acts[M.ends[s]],
      kind = `${q.out} ${q.by === "still" ? "restart" : last ? `last ball, ${M.scenes[s].kind}` : "build-up"}`;
    (G[kind] ??= []).push(c);
    if (c < 1 && q.out === "pass")
      bad.push(
        `${q.free.toFixed(1)}s ${kind} L${L.toFixed(0)} man ${who} (slot ${who % 11}) ${c.toFixed(2)} m off, ${at.toFixed(0)} m along`,
      );
  });
  console.log(id);
  for (const [k, v] of Object.entries(G))
    console.log(
      "  ",
      k.padEnd(34),
      String(v.length).padStart(3),
      "under 1 m",
      v.filter((x) => x < 1).length,
      " under 2 m",
      v.filter((x) => x < 2).length,
    );
  console.log(bad.slice(0, 14).join("\n"));
}
