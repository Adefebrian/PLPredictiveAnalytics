// Every ball played from one man to the next: how fast it leaves, how fast it arrives, and how the next man meets it. passes.ts <id> [t t t: moments to explain]
import { stage } from "./stagelib.ts";
const [id = "2645363", ...ask] = process.argv.slice(2),
  { M } = (await stage(id)) as any,
  acts = M.acts as any[],
  q = (v: number[], p: number) => {
    const s = [...v].sort((a, b) => a - b);
    return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : NaN;
  },
  sp = (t: number) => {
    const a = M.ballOnly(t - 0.02),
      b = M.ballOnly(t + 0.02);
    return Math.hypot(b.x - a.x, b.z - a.z) / 0.04;
  };
const bins: [number, number][] = [
    [0, 8],
    [8, 14],
    [14, 22],
    [22, 35],
    [35, 99],
  ],
  rows = acts.flatMap((a, k) => {
    const n = acts[k + 1];
    if (!n || a.who < 0 || n.who < 0 || a.who < 11 !== n.who < 11 || !["pass", "high"].includes(a.out)) return [];
    const T = n.recv - a.free,
      d = Math.hypot(n.a.x - a.b.x, n.a.z - a.b.z),
      m = M.look(n.recv, n.who),
      before = M.look(n.recv - 0.5, n.who),
      dir = [(n.a.x - a.b.x) / d, (n.a.z - a.b.z) / d],
      v = Math.hypot(m.vx, m.vz);
    return [
      {
        d,
        T,
        high: a.out === "high",
        go: sp(a.free + 0.05),
        arr: sp(n.recv - 0.05),
        after: sp(n.recv + 0.12),
        v,
        meets: -(m.vx * dir[0]! + m.vz * dir[1]!),
        kv: (() => {
          const p = M.look(a.free, a.who);
          return Math.hypot(p.vx, p.vz);
        })(),
        hold: n.free - n.recv,
        by: n.by,
        before,
      },
    ];
  });
console.log(id, "passes", rows.length, "high", rows.filter((r) => r.high).length);
console.log(
  "length m     n  leaves m/s  arrives m/s  mean m/s   0.1 s after the touch   receiver m/s   towards the ball m/s   seconds held",
);
for (const h of [false, true])
  for (const [a, b] of bins) {
    const l = rows.filter((r) => r.high === h && r.d >= a && r.d < b);
    if (l.length < 2) continue;
    const f = (g: (r: any) => number) => q(l.map(g), 0.5).toFixed(1).padStart(6);
    console.log(
      `${h ? "high" : "low "} ${a}-${b}`.padEnd(11),
      String(l.length).padStart(3),
      f((r) => r.go),
      "    ",
      f((r) => r.arr),
      "    ",
      f((r) => r.d / r.T),
      "         ",
      f((r) => r.after),
      "            ",
      f((r) => r.v),
      "          ",
      f((r) => r.meets),
      "          ",
      f((r) => r.hold),
    );
  }
for (const s of ask) {
  const t = +s,
    k = acts.findLastIndex((a) => a.recv <= t),
    a = acts[k],
    n = acts[k + 1],
    b = M.ballOnly(t),
    sc = M.scenes.find((x: any) => t >= x.start - 3 && t <= x.end + 3);
  console.log(
    `${t}s ball ${b.x.toFixed(1)},${b.y.toFixed(2)},${b.z.toFixed(1)} speed ${sp(t - 0.04).toFixed(1)} then ${sp(t + 0.04).toFixed(1)} | act ${k} who ${a.who} by ${a.by} out ${a.out} recv ${a.recv.toFixed(2)} free ${a.free.toFixed(2)} | next who ${n?.who} by ${n?.by} recv ${n?.recv.toFixed(2)} | scene ${sc?.kind} shot ${sc?.shot.toFixed(2)} arrives ${sc?.arrives.toFixed(2)} saved ${sc?.saved} goal ${sc?.goal}`,
  );
}
