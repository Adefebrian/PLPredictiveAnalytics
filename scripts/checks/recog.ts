// Can the formation be read from where the men stand? The same test for a real match and ours. recog.ts [ids]
import { stage } from "./stagelib.ts";
import { placesOf } from "../../docs/design/night/forms.ts";
const NAMES = ["4-3-3", "4-2-3-1", "4-4-2", "4-1-4-1", "3-4-2-1", "3-5-2", "3-4-3", "5-3-2", "5-4-1", "4-4-1-1"],
  FAM = (n: string) => (n[0] === "4" ? (/^4-(4-2|4-1-1)$/.test(n) ? "442" : "433") : "back three or five");
const S = import.meta.dir + "/";
type P = [number, number];
const norm = (v: P[]): P[] => {
  const mx = v.reduce((s, p) => s + p[0], 0) / v.length,
    my = v.reduce((s, p) => s + p[1], 0) / v.length;
  const sx = Math.sqrt(v.reduce((s, p) => s + (p[0] - mx) ** 2, 0) / v.length) || 1,
    sy = Math.sqrt(v.reduce((s, p) => s + (p[1] - my) ** 2, 0) / v.length) || 1;
  return v.map((p) => [((p[0] - mx) / sx) * 10, ((p[1] - my) / sy) * 13] as P);
};
const T = NAMES.map((n) =>
  norm(
    placesOf(n)
      .slice(1)
      .map((s) => [s.x, s.y] as P),
  ),
);
const match = (a: P[], b: P[]) => {
  const g = a.map((_, i) => i),
    c = (i: number, j: number) => (a[i]![0] - b[j]![0]) ** 2 + (a[i]![1] - b[j]![1]) ** 2;
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < 10; i++)
      for (let j = i + 1; j < 10; j++)
        if (c(i, g[j]!) + c(j, g[i]!) < c(i, g[i]!) + c(j, g[j]!) - 1e-9) {
          [g[i], g[j]] = [g[j]!, g[i]!];
          again = true;
        }
  }
  return Math.sqrt(g.reduce((s, j, i) => s + c(i, j), 0) / 10);
};
const test = (
  name: string,
  want: string,
  at: (k: number) => P[] | null,
  n: number,
  win: number,
  own: (k: number) => number,
) => {
  for (const o of [1, 0]) {
    let ok = 0,
      fam = 0,
      top3 = 0,
      tot = 0,
      res = 0,
      sum: P[] = Array.from({ length: 10 }, () => [0, 0]),
      c = 0;
    for (let k = 0; k < n; k++) {
      const v = own(k) === o ? at(k) : null;
      if (v) {
        v.forEach((p, i) => {
          sum[i]![0] += p[0];
          sum[i]![1] += p[1];
        });
        c++;
      }
      if (c >= win) {
        const m = norm(sum.map((p) => [p[0] / c, p[1] / c] as P)),
          e = T.map((t) => match(m, t)),
          r = e.map((x, i) => [x, i] as P).sort((a, b) => a[0] - b[0]);
        tot++;
        const w = NAMES.indexOf(want);
        if (r[0]![1] === w) ok++;
        if (FAM(NAMES[r[0]![1]]!) === FAM(want)) fam++;
        if (r.slice(0, 3).some((x) => x[1] === w)) top3++;
        res += e[w]!;
        sum = Array.from({ length: 10 }, () => [0, 0]);
        c = 0;
      }
    }
    console.log(
      name.padEnd(30),
      want.padEnd(8),
      o ? "with ball   " : "without ball",
      "windows",
      String(tot).padStart(3),
      "named exactly",
      ((100 * ok) / tot).toFixed(0).padStart(3) + "%",
      "in the best three",
      ((100 * top3) / tot).toFixed(0).padStart(3) + "%",
      "right family",
      ((100 * fam) / tot).toFixed(0).padStart(3) + "%",
      "off the drawing",
      (res / tot).toFixed(1),
      "m",
    );
  }
};
const meta = (await Bun.file(S + "real.json").json()) as any,
  D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
  C = (meta.men.length + 1) * 2 + 2;
for (const team of [...new Set(meta.men.map((m: any) => m[0]))] as string[]) {
  const idx = meta.men
    .map((m: any, i: number) => [m, i])
    .filter(([m]: any) => m[0] === team && m[1] !== "TW")
    .map(([, i]: any) => i as number);
  if (idx.length < 10) {
    console.log("real", team, "has", idx.length, "men for the whole half, left out");
    continue;
  }
  let gk = 0,
    c = 0;
  const g = meta.men.findIndex((m: any) => m[0] === team && m[1] === "TW");
  for (let k = 0; k < meta.frames; k += 500) {
    gk += D[k * C + g * 2]!;
    c++;
  }
  const f = gk / c < 0 ? 1 : -1;
  const code = team.endsWith("B") ? 1 : 0;
  void code;
  for (const want of ["4-2-3-1", "4-3-3"])
    test(
      "real, side " + team.slice(-1),
      want,
      (k) => {
        const q = k * 5;
        if (D[q * C + C - 1] !== 1) return null;
        return idx.map((i: number) => [f * D[q * C + i * 2]! + 52.5, 34 - f * D[q * C + i * 2 + 1]!] as P);
      },
      Math.floor(meta.frames / 5),
      150,
      (k) => (D[k * 5 * C + C - 2] === (process.env.CODE === "2" ? 2 : 1) ? 1 : 0),
    );
}
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M, forms } = (await stage(id)) as any;
  for (const side of [0, 1])
    for (const [i, sh] of forms[side].entries()) {
      if (!NAMES.includes(sh.shape)) continue;
      const until = forms[side][i + 1]?.from ?? 200;
      let last = 0;
      const n = Math.floor(M.total * 5) - 5,
        has = new Int8Array(n),
        ok = new Uint8Array(n);
      for (let k = 0; k < n; k++) {
        const t = k / 5,
          m = M.at(t),
          s = m.scene,
          mi = M.minuteAt(t);
        if (m.holder >= 0) last = m.holder < 11 ? 0 : 1;
        has[k] = last === side ? 1 : 0;
        ok[k] =
          mi >= sh.from &&
          mi < until &&
          !(
            (t > s.arrives + 0.4 && t <= s.end) ||
            M.scenes.some((x: any) => x.set && t > x.set.from - 1 && t < x.set.until + 2) ||
            M.kicks.some((x: any) => t < x.at + 4 && t > x.at - 9)
          )
            ? 1
            : 0;
      }
      test(
        id + (side ? " away" : " home"),
        sh.shape,
        (k) =>
          ok[k]
            ? Array.from({ length: 10 }, (_, j) => {
                const p = M.look(k / 5, side * 11 + j + 1);
                return [side ? 52.5 - p.x : p.x + 52.5, side ? 34 - p.z : p.z + 34] as P;
              })
            : null,
        n,
        150,
        (k) => has[k]!,
      );
    }
}
