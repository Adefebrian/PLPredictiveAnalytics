// Where does the slow ball come from, and why are balls played high? rest.ts <id>
import { stage } from "./stagelib.ts";
const [id = "2645363"] = process.argv.slice(2),
  { M } = (await stage(id)) as any,
  acts = M.acts as any[],
  by: Record<string, [number, number]> = {};
let live = 0;
for (let t = 1; t < M.total - 1; t += 0.04) {
  const k = acts.findLastIndex((a) => a.recv <= t),
    a = acts[k],
    sc = M.scenes.find((s: any) => t > s.arrives + 0.4 && t <= s.end);
  if (!a || sc) continue;
  const p = M.ballOnly(t - 0.1),
    q = M.ballOnly(t + 0.1),
    v = Math.hypot(q.x - p.x, q.z - p.z) / 0.2,
    key = t < a.free ? "held: " + a.by : "on its way: " + a.out;
  live++;
  (by[key] ??= [0, 0])[0]++;
  if (v < 1) by[key]![1]++;
}
for (const [k, [n, s]] of Object.entries(by).sort((a, b) => b[1][1] - a[1][1]))
  console.log(
    k.padEnd(22),
    "share of time",
    ((100 * n) / live).toFixed(1).padStart(5) + "%",
    " under 1 m/s",
    ((100 * s) / live).toFixed(1).padStart(5) + "%",
  );
const highs = acts.flatMap((a, k) => {
  const n = acts[k + 1];
  return a.out === "high" && n?.who >= 0 && a.who >= 0 && a.who < 11 === n.who < 11
    ? [
        `${a.by === "still" ? "dead ball" : n.by === "touch" ? "cross" : "open play"} ${Math.hypot(n.a.x - a.b.x, n.a.z - a.b.z).toFixed(0)} m`,
      ]
    : [];
});
const c: Record<string, string[]> = {};
highs.forEach((h) => {
  const [a, b] = [h.replace(/ \d+ m$/, ""), h.match(/\d+/)![0]];
  (c[a!] ??= []).push(b);
});
for (const k in c) console.log("high,", k, c[k]!.length, ":", c[k]!.sort((a, b) => +a - +b).join(" "));
const open = acts.filter((a, k) => {
  const n = acts[k + 1];
  return a.by === "feet" && ["pass", "high"].includes(a.out) && n?.by === "feet";
});
console.log("open play passes to feet", open.length, "high", open.filter((a) => a.out === "high").length);
