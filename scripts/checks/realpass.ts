// The same for the real match: speed just after a man lets the ball go, mean speed, speed as the next one gets it, and how he moves to it.
const S = Bun.fileURLToPath(new URL("../../scripts/checks/", import.meta.url)),
  meta = (await Bun.file(S + "real.json").json()) as any,
  D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
  nm = meta.men.length,
  C = (nm + 1) * 2 + 2,
  b = nm * 2,
  q = (v: number[], p: number) => {
    const s = [...v].sort((a, b) => a - b);
    return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : NaN;
  };
const team = (i: number) => (meta.men[i][0] === meta.men[0][0] ? 0 : 1),
  B = (k: number) => [D[k * C + b]!, D[k * C + b + 1]!] as const,
  P = (k: number, i: number) => [D[k * C + i * 2]!, D[k * C + i * 2 + 1]!] as const,
  live = (k: number) => D[k * C + C - 1] === 1,
  sp = (k: number, w = 3) => {
    const a = B(k - w),
      c = B(k + w);
    return (Math.hypot(c[0] - a[0], c[1] - a[1]) * 25) / (2 * w);
  };
type T = { who: number; a: number; z: number };
const spells: T[] = [];
let cur: T | null = null;
for (let k = 10; k < meta.frames - 10; k++) {
  if (!live(k)) {
    cur = null;
    spells.push({ who: -1, a: k, z: k });
    continue;
  }
  const [x, z] = B(k);
  let w = -1,
    d = 9e9;
  for (let i = 0; i < nm; i++) {
    const p = P(k, i),
      e = Math.hypot(p[0] - x, p[1] - z);
    if (e < d) {
      d = e;
      w = i;
    }
  }
  if (d < 1.3) {
    if (cur && cur.who === w) cur.z = k;
    else {
      cur = { who: w, a: k, z: k };
      spells.push(cur);
    }
  }
}
const R: any[] = [];
for (let i = 1; i < spells.length; i++) {
  const a = spells[i - 1]!,
    n = spells[i]!;
  if (a.who < 0 || n.who < 0 || a.who === n.who || team(a.who) !== team(n.who) || n.z - n.a < 4) continue;
  const k0 = a.z,
    k1 = n.a,
    T = (k1 - k0) / 25;
  if (T < 0.2) continue;
  const s = B(k0),
    e = B(k1),
    d = Math.hypot(e[0] - s[0], e[1] - s[1]);
  if (d < 4) continue;
  const u = [(e[0] - s[0]) / d, (e[1] - s[1]) / d],
    m0 = P(k1 - 6, n.who),
    m1 = P(k1 + 2, n.who),
    vx = ((m1[0] - m0[0]) * 25) / 8,
    vz = ((m1[1] - m0[1]) * 25) / 8;
  let peak = 0;
  for (let k = k0; k < Math.min(k1, k0 + 12); k++) peak = Math.max(peak, sp(k, 2));
  R.push({
    d,
    go: peak,
    mean: d / T,
    arr: sp(Math.max(k0 + 3, k1 - 4), 3),
    after: sp(k1 + 8, 3),
    v: Math.hypot(vx, vz),
    meets: -(vx * u[0]! + vz * u[1]!),
    hold: (n.z - n.a) / 25,
  });
}
console.log("real passes", R.length);
console.log("length m     n  leaves  mean  arrives  0.3 s later  receiver m/s  towards the ball p10/50/90  held s");
for (const [a, c] of [
  [4, 8],
  [8, 14],
  [14, 22],
  [22, 35],
  [35, 99],
] as const) {
  const l = R.filter((r) => r.d >= a && r.d < c),
    f = (g: (r: any) => number, p = 0.5) => q(l.map(g), p).toFixed(1).padStart(5);
  console.log(
    `${a}-${c}`.padEnd(10),
    String(l.length).padStart(4),
    f((r) => r.go),
    f((r) => r.mean),
    f((r) => r.arr),
    "   ",
    f((r) => r.after),
    "       ",
    f((r) => r.v),
    "        ",
    f((r) => r.meets, 0.1),
    f((r) => r.meets),
    f((r) => r.meets, 0.9),
    "     ",
    f((r) => r.hold),
  );
}
