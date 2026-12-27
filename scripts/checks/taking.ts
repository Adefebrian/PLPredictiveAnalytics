// How hard a man brakes, turns and pushes off around the moment he takes the ball, in the real match and in ours. taking.ts <ids>
import { stage } from "./stagelib.ts";
const S = import.meta.dir + "/",
  q = (v: number[], p: number) => {
    const s = [...v].sort((a, b) => a - b);
    return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : NaN;
  };
type Look = (t: number) => [number, number];
const BINS = [-1.2, -0.8, -0.4, 0, 0.4, 0.8];
const smooth = (f: Look, t: number): [number, number] => {
  let x = 0,
    z = 0;
  for (let d = -5; d <= 5; d++) {
    const p = f(t + d * 0.04);
    x += p[0] / 11;
    z += p[1] / 11;
  }
  return [x, z];
};
const row = (name: string, takes: { at: Look; t: number }[]) => {
  const out = BINS.map((b) => {
    const v: number[] = [],
      a: number[] = [];
    for (const k of takes) {
      const p = [-0.24, -0.12, 0, 0.12, 0.24].map((d) => smooth(k.at, k.t + b + d));
      if (p.some((x) => !Number.isFinite(x[0]))) continue;
      const v0 = [(p[2]![0] - p[0]![0]) / 0.24, (p[2]![1] - p[0]![1]) / 0.24],
        v1 = [(p[4]![0] - p[2]![0]) / 0.24, (p[4]![1] - p[2]![1]) / 0.24];
      v.push(Math.hypot((v0[0]! + v1[0]!) / 2, (v0[1]! + v1[1]!) / 2));
      a.push(Math.hypot(v1[0]! - v0[0]!, v1[1]! - v0[1]!) / 0.24);
    }
    return `${q(v, 0.5).toFixed(1)} ${q(a, 0.5).toFixed(1)}/${q(a, 0.9).toFixed(1)}`;
  });
  console.log(name.padEnd(9), String(takes.length).padStart(4), out.map((x) => x.padStart(14)).join(""));
};
console.log("speed, then acceleration p50/p90, this many seconds from the touch");
console.log("".padEnd(14), BINS.map((b) => `${b} s`.padStart(14)).join(""));
{
  const meta = (await Bun.file(S + "real.json").json()) as any,
    D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
    nm = meta.men.length,
    C = (nm + 1) * 2 + 2,
    b = nm * 2,
    takes: { at: Look; t: number }[] = [];
  let cur = -1,
    since = 0;
  for (let k = 50; k < meta.frames - 50; k++) {
    if (D[k * C + C - 1] !== 1) {
      cur = -1;
      continue;
    }
    let w = -1,
      d = 9e9;
    for (let i = 0; i < nm; i++) {
      const e = Math.hypot(D[k * C + i * 2]! - D[k * C + b]!, D[k * C + i * 2 + 1]! - D[k * C + b + 1]!);
      if (e < d) {
        d = e;
        w = i;
      }
    }
    if (d < 1.1 && w !== cur) {
      if (since++ >= 4) {
        cur = w;
        since = 0;
        if (meta.men[w][1] !== "TW") {
          const i = w,
            t = k / 25 - 0.16;
          takes.push({
            t,
            at: (u) => {
              const f = Math.round(u * 25);
              return [D[f * C + i * 2]!, D[f * C + i * 2 + 1]!];
            },
          });
        }
      }
    } else since = 0;
  }
  row("real", takes);
}
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any;
  row(
    id,
    (M.acts as any[])
      .filter((a) => a.who >= 0 && a.who % 11 && a.by === "feet" && a.recv > 5)
      .map((a) => ({
        t: a.recv,
        at: (u: number) => {
          const p = M.look(u, a.who);
          return [p.x, p.z];
        },
      })),
  );
}
