// Does a man on the pitch behave as his own numbers say? likeness.ts <id> [<id> ...] measures and keeps those matches, several at a time if you like; likeness.ts pool <id> ... adds them up.
// Every man with 25 minutes or more on the pitch is compared with others in his place: the trait the engine was given (data/traits.json) against what he did.
import { stage } from "./stagelib.ts";
const T = ((await Bun.file(new URL("../../data/traits.json", import.meta.url)).json()) as any).men,
  HZ = 5,
  rows: any[] = [],
  pool = process.argv[2] === "pool",
  ids = process.argv.slice(pool ? 3 : 2),
  KEPT = (process.env.TMPDIR ?? "/tmp") + "/likeness-";
if (pool) for (const id of ids) rows.push(...((await Bun.file(KEPT + id + ".json").json()) as any[]));
else
  for (const id of ids) {
    const from = rows.length;
    const { M } = (await stage(id)) as any,
      who = new Map<string, any>();
    const man = (i: number, t: number) => {
      const n = M.nameAt(i, t);
      let r = who.get(n);
      if (!r)
        who.set(
          n,
          (r = {
            n,
            g: "",
            s: 0,
            own: 0,
            deep: 0,
            ahead: 0,
            wide: 0,
            touch: 0,
            carry: 0,
            carries: 0,
            near: 0,
            runs: 0,
            up: false,
          }),
        );
      return r;
    };
    for (let t = 0; t < M.scenes.at(-1).end; t += 1 / HZ) {
      const m = M.at(t);
      if (t > m.scene.arrives + 0.4 && t <= m.scene.end) continue;
      const q = M.acts[M.spell(t)];
      if (!q || q.who < 0) continue;
      const s = q.who < 11 ? 0 : 1;
      for (let i = 0; i < 22; i++) {
        if (i % 11 === 0 || m.gone[i]) continue;
        const p = m.men[i],
          r = man(i, t);
        r.s++;
        if (!r.g) r.g = M.seats[i < 11 ? 0 : 1][0].slots[i % 11].role;
        if ((i < 11 ? 0 : 1) === s) {
          r.own++;
          r.wide += Math.abs(p.z);
        } else {
          const d = Math.hypot(p.x - m.ball.x, p.z - m.ball.z);
          if (d < 4) r.near++;
        }
      }
    }
    for (const d of M.sets) if (d.kind === 0 || d.kind === 3) man(d.who, d.t).runs++;
    M.acts.forEach((q: any) => {
      if (q.who < 0 || q.by === "gloves" || q.by === "hands" || q.who % 11 === 0) return;
      const r = man(q.who, q.recv);
      r.touch++;
      if (q.by === "feet" && q.free - q.recv > 0.3) {
        r.carries++;
        r.carry += Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z);
      }
    });
    for (const r of who.values()) if (r.s > 25 * 3 && T[r.n] && r.g) rows.push(r);
    await Bun.write(KEPT + id + ".json", JSON.stringify(rows.slice(from)));
  }
if (!pool) process.exit(0);
const val: Record<string, [string, (r: any) => number]> = {
  "looked for (hub): times on the ball a minute": ["hub", (r) => r.touch / r.own],
  "takes men on (carry): metres a carry": ["carry", (r) => (r.carries > 2 ? r.carry / r.carries : NaN)],
  "beyond the line (run): runs a minute": ["run", (r) => r.runs / r.own],
  "stays wide (wide): metres from the middle": ["wide", (r) => r.wide / r.own],
  "tackles (bite): time within 4 m of the ball": ["bite", (r) => r.near / Math.max(1, r.s - r.own)],
};
console.log("men", rows.length);
for (const [k, [t, f]] of Object.entries(val)) {
  const by = new Map<string, any[]>();
  for (const r of rows) {
    const v = f(r);
    if (Number.isFinite(v)) by.set(r.g, [...(by.get(r.g) ?? []), [T[r.n][t], v]]);
  }
  let xy = 0,
    xx = 0,
    yy = 0,
    n = 0;
  const hi: number[] = [],
    lo: number[] = [];
  for (const l of by.values()) {
    if (l.length < 4) continue;
    const mx = l.reduce((a, q) => a + q[0], 0) / l.length,
      my = l.reduce((a, q) => a + q[1], 0) / l.length;
    for (const [x, y] of l) {
      xy += (x - mx) * (y / my - 1);
      xx += (x - mx) ** 2;
      yy += (y / my - 1) ** 2;
      n++;
      (x > mx ? hi : lo).push(y / my);
    }
  }
  const m = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  console.log(
    k.padEnd(48),
    "n",
    String(n).padStart(4),
    " correlation",
    (xy / Math.sqrt(xx * yy)).toFixed(2),
    " upper half does",
    (100 * (m(hi) / m(lo) - 1)).toFixed(0) + "% more than the lower",
  );
}
