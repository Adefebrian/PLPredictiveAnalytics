// the biggest turn between neighbouring frames of each walking clip, per leg joint, and at the seam of the loop
const { readFootballer } = (await import("../../assets/footballer/rig.ts")) as any;
const f = readFootballer(
    await Bun.file(Bun.fileURLToPath(new URL("../../assets/footballer/footballer.bin", import.meta.url))).arrayBuffer(),
  ),
  N = f.bones.length;
for (const n of ["walk", "brisk", "jog", "run", "sprint"]) {
  const c = f.clips[n],
    out: string[] = [];
  for (const b of ["L_Thigh", "R_Thigh", "L_Calf", "R_Calf"]) {
    const i = f.bones.findIndex((x: any) => x.name.endsWith(b)),
      q = (k: number) => {
        const o = (k * N + i) * 4,
          v = [0, 1, 2, 3].map((j) => c.q[o + j]),
          l = Math.hypot(...v);
        return v.map((x) => x / l);
      },
      a = Array.from({ length: c.frames }, (_, k) => {
        const x = q(k),
          y = q((k + 1) % c.frames);
        return 2 * Math.acos(Math.min(1, Math.abs(x.reduce((s, v, j) => s + v * y[j]!, 0)))) * 57.3;
      });
    const s = [...a].sort((x, y) => x - y);
    out.push(`${b} median ${s[s.length >> 1]!.toFixed(1)} max ${s.at(-1)!.toFixed(1)} at ${a.indexOf(s.at(-1)!)}`);
  }
  console.log(
    n,
    c.frames,
    "frames",
    c.seconds.toFixed(2),
    "s,",
    (c.stride / c.seconds).toFixed(2),
    "m/s |",
    out.join(" | "),
  );
}
