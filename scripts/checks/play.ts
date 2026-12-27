// The passing as a whole, and how long the page needs to work a match out: play.ts <ids>
import { stage } from "./stagelib.ts";
import { inspect } from "../../docs/design/night/laws.ts";
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const t0 = performance.now(),
    { M } = (await stage(id)) as any,
    ms = performance.now() - t0,
    A = M.acts as any[],
    P = A.flatMap((a, k) => {
      const n = A[k + 1];
      return n &&
        a.who >= 0 &&
        n.who >= 0 &&
        a.who < 11 === n.who < 11 &&
        a.by !== "still" &&
        a.by !== "hands" &&
        n.by === "feet" &&
        ["pass", "high"].includes(a.out)
        ? [{ a, n, d: Math.hypot(n.a.x - a.b.x, n.a.z - a.b.z), f: (a.who < 11 ? 1 : -1) * (n.a.x - a.b.x) }]
        : [];
    }),
    hi = P.filter((p) => p.a.out === "high"),
    g = (l: any[]) =>
      l
        .map((x) => x.d.toFixed(0))
        .sort((a, b) => +a - +b)
        .join(" ");
  console.log(
    `${id}: ${(ms / 1000).toFixed(1)} s to work out, ${(M.total / 60).toFixed(1)} min; open-play passes ${P.length}, high ${hi.length} (${((100 * hi.length) / P.length).toFixed(0)}%) of ${g(hi)} m; forward ${((100 * P.filter((p) => p.f > 2).length) / P.length).toFixed(0)}%, back ${((100 * P.filter((p) => p.f < -2).length) / P.length).toFixed(0)}%; breaches of the laws ${inspect(M).length}`,
  );
}
