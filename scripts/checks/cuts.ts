import { stage } from "./stagelib.ts";
for (const id of process.argv[2]!.split(",")) {
  const { M } = (await stage(id)) as any;
  const cut = M.cuts.reduce((s: number, c: any) => s + c.to - c.from, 0);
  let live = 0,
    still = 0,
    slow = 0,
    p: any = null;
  for (let t = 0; t < M.total - 0.2;) {
    const n = M.next(t, 0.1),
      b = M.at(n).ball;
    if (n - t < 0.11 && p) {
      const v = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) * 10;
      live++;
      if (v < 1) still++;
      if (v < 3) slow++;
    }
    p = { ...b };
    t = n;
  }
  const S = M.scenes.length;
  console.log(
    id,
    "total",
    M.total.toFixed(0),
    "s, left out",
    cut.toFixed(0),
    "s in",
    M.cuts.length,
    "cuts; watched",
    (M.total - cut).toFixed(0),
    "s;",
    S,
    "scenes,",
    ((M.total - cut) / S).toFixed(1),
    "s each; ball under 1 m/s",
    ((100 * still) / live).toFixed(1) + "%, under 3",
    ((100 * slow) / live).toFixed(1) + "%",
  );
  if (process.argv[3]) console.log(M.cuts.map((c: any) => `${c.from.toFixed(1)}>${c.to.toFixed(1)}`).join(" "));
}
