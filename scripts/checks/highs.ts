import { stage } from "./stagelib.ts";
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    lift = new Set(M.patience.lift),
    T: Record<string, number[]> = {};
  let all = 0;
  M.acts.forEach((q: any, k: number) => {
    const n = M.acts[k + 1];
    if (
      !n ||
      q.who < 0 ||
      n.who < 0 ||
      q.by === "still" ||
      q.by === "hands" ||
      q.who < 11 !== n.who < 11 ||
      !["pass", "high"].includes(q.out)
    )
      return;
    all++;
    if (q.out !== "high") return;
    const s = M.scenes.findIndex((s: any) => q.free <= s.end),
      first = k <= (M.ends[s - 1] ?? -1) + 3,
      to = M.ends[s] - k,
      L = Math.hypot(n.a.x - q.b.x, n.a.z - q.b.z);
    (T[
      `${lift.has(k) ? "someone in the way" : "far"}, ${to === 1 ? "the final ball" : to === 2 ? "to the man before last" : "earlier"}`
    ] ??= []).push(Math.round(L));
  });
  console.log(id, "passes from the foot", all);
  for (const [k, v] of Object.entries(T)) console.log("  ", k.padEnd(44), v.length, v.sort((a, b) => a - b).join(" "));
}
