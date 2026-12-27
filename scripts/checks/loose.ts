// The ball between two sides: who wins it, how, and does anybody react? loose.ts <ids>
import { stage } from "./stagelib.ts";
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    A = M.acts as any[];
  const turns = A.flatMap((a, k) => {
    const n = A[k + 1];
    if (!n || a.who < 0 || n.who < 0 || a.who < 11 === n.who < 11 || a.out === "shot" || a.by === "still") return [];
    const T = n.recv - a.free,
      p = M.look(a.free, n.who),
      q = M.look(n.recv, n.who),
      l = Math.hypot(n.a.x - a.b.x, n.a.z - a.b.z),
      dx = (n.a.x - a.b.x) / l,
      dz = (n.a.z - a.b.z) / l,
      off = Math.abs(-(p.x - a.b.x) * dz + (p.z - a.b.z) * dx);
    let mate = 99;
    for (let i = a.who < 11 ? 0 : 11, e = i + 11; i < e; i++)
      if (i !== a.who) {
        const m = M.look(n.recv, i);
        mate = Math.min(mate, Math.hypot(m.x - n.a.x, m.z - n.a.z));
      }
    const s = M.scenes.find((x: any) => a.free >= x.start - 25 && a.free <= x.end);
    return [{ t: a.free, by: a.by, out: a.out, T, l, off, ran: Math.hypot(q.x - p.x, q.z - p.z), mate, kind: s?.kind }];
  });
  console.log(id, "ball given to the other side in play:", turns.length);
  for (const x of turns.slice(0, 14))
    console.log(
      `  ${x.t.toFixed(1)}s ${x.by}>${x.out} ${x.l.toFixed(0)} m in ${x.T.toFixed(1)} s; the winner came ${x.ran.toFixed(1)} m and stood ${x.off.toFixed(1)} m off its line; nearest mate of the passer ${x.mate.toFixed(1)} m from there`,
    );
}
