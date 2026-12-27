// How each place in the side behaves, in six real matches (SkillCorner open data) and in ours: where he stands against the ball, the last line and his man, and how he runs. roles.ts [ids]
import { stage } from "./stagelib.ts";
import { PLACE } from "../../assets/footballer/bearing.ts";
import { DIR, matches } from "../data/lib/tracking.ts";
const ROLES = ["CB", "FB", "DM", "CM", "AM", "W", "CF"],
  FILE = import.meta.dir + "/real-roles.json",
  q = (v: number[], p: number) => {
    v.sort((a, b) => a - b);
    return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))]! : NaN;
  };
/** One look at the field, seen by the side that has the ball: it attacks towards +x. */
type Man = { role: string; own: boolean; x: number; y: number; vx: number; vy: number };
type View = {
  bx: number;
  by: number;
  /** Metres the ball has come upfield in the last four seconds. */ go: number;
  men: Man[];
};
type Bag = Record<string, number[]>;
const collect = (views: Iterable<View>): Bag => {
  const bag: Bag = {},
    put = (k: string, v: number) => (bag[k] ??= []).push(v);
  for (const w of views) {
    const foes = w.men.filter((m) => !m.own && m.role !== "GK"),
      line = Math.max(
        ...w.men
          .filter((m) => !m.own)
          .map((m) => m.x)
          .sort((a, b) => b - a)
          .slice(1, 2),
      ),
      third = w.bx < 35 ? "own" : `${w.bx < 70 ? "mid" : "last"}${w.go > 9 ? " fast" : ""}`;
    if (w.go > -900) put("quick", w.go > 9 ? 100 : 0);
    for (const m of w.men) {
      const v = Math.hypot(m.vx, m.vy);
      if (m.role === "GK") {
        const x = m.own ? m.x : 105 - m.x,
          b = m.own ? w.bx : 105 - w.bx;
        put(`GK ${m.own ? "has" : "not"} ${b < 25 ? "near" : b < 52 ? "own half" : "far"} out`, x);
        put(`GK ${m.own ? "has" : "not"} ${b < 25 ? "near" : b < 52 ? "own half" : "far"} fast`, v > 3 ? 100 : 0);
        continue;
      }
      if (!ROLES.includes(m.role)) continue;
      const at = Math.hypot(m.x - w.bx, m.y - w.by),
        k = `${m.role} ${m.own ? "has" : "not"} ${third}`;
      if (at < 1.6) continue;
      const near = Math.min(
        ...(m.own ? foes : w.men.filter((o) => o.own && o.role !== "GK")).map((o) => Math.hypot(o.x - m.x, o.y - m.y)),
      );
      put(`${k} wide`, Math.abs(m.y - 34));
      put(`${k} ahead`, (m.x - w.bx) * (m.own ? 1 : 1));
      if (m.own) put(`${k} line`, line - m.x);
      put(`${k} near`, near);
      put(`${k} run`, v > 5.5 ? 100 : 0);
      put(`${k} walk`, v < 2 ? 100 : 0);
      put(`${k} v`, v);
    }
  }
  return bag;
};
const sum = (bag: Bag) =>
  Object.fromEntries(
    Object.entries(bag)
      .map(([k, v]) => [k, /(run|walk|fast|quick)$/.test(k) ? v.reduce((a, b) => a + b, 0) / v.length : q(v, 0.5)])
      .concat(Object.entries(bag).map(([k, v]) => [`n ${k}`, v.length])),
  );
const real = async () => {
  if (await Bun.file(FILE).exists()) return Bun.file(FILE).json();
  const all: View[] = [];
  for (const m of (await matches()) as any[]) {
    const info = (await Bun.file(`${DIR}/${m.id}_match.json`).json()) as any,
      role = new Map(info.players.map((p: any) => [String(p.id), PLACE[p.player_role.acronym] ?? "?"])),
      team = new Map(info.players.map((p: any) => [String(p.id), p.team_id]));
    const own = m.rows.filter((r: any) => r.event_type === "player_possession"),
      need = new Set<number>(),
      at: [number, any][] = [];
    for (const r of own)
      for (let f = +r.frame_start; f <= +r.frame_end!; f += 4) {
        at.push([f, r]);
        for (const d of [-40, -2, 0, 2]) need.add(f + d);
        if (role.get(String(r.player_id)) === "?") role.set(String(r.player_id), PLACE[r.player_position] ?? "?");
      }
    const fr = new Map<number, any>();
    {
      const text = await Bun.file(`${DIR}/${m.id}_tracking_extrapolated.jsonl`).text();
      let i = 0;
      while (i < text.length) {
        let e = text.indexOf("\n", i);
        if (e < 0) e = text.length;
        const n = Number(text.slice(i + 10, text.indexOf(",", i)));
        if (need.has(n)) {
          const o = JSON.parse(text.slice(i, e)),
            l = o.player_data.map((p: any) => ({ id: p.player_id, x: p.x, y: p.y }));
          l.ball = o.ball_data?.x == null ? null : o.ball_data;
          fr.set(n, l);
        }
        i = e + 1;
      }
    }
    for (const [f, r] of at) {
      const a = fr.get(f - 2),
        b = fr.get(f),
        c = fr.get(f + 2);
      if (!a || !b || !c || !b.ball) continue;
      const s = r.attacking_side === "left_to_right" ? 1 : -1;
      const T = team.get(String(r.player_id));
      const z = fr.get(f - 40)?.ball;
      all.push({
        go: z ? (b.ball.x - z.x) * s : -999,
        bx: b.ball.x * s + 52.5,
        by: b.ball.y * s + 34,
        men: b.map((p: any) => {
          const o = a.find((e: any) => e.id === p.id),
            n = c.find((e: any) => e.id === p.id);
          return {
            role: role.get(String(p.id)) ?? "?",
            own: team.get(String(p.id)) === T,
            x: p.x * s + 52.5,
            y: p.y * s + 34,
            vx: o && n ? (n.x - o.x) * 2.5 * s : 0,
            vy: o && n ? (n.y - o.y) * 2.5 * s : 0,
          };
        }),
      });
    }
  }
  const s = sum(collect(all));
  await Bun.write(FILE, JSON.stringify(s));
  return s;
};
const ours = async (id: string): Promise<View[]> => {
  const { M } = (await stage(id)) as any,
    out: View[] = [];
  for (let t = 1; t < M.total - 1; t += 0.4) {
    const n = M.at(t);
    if (
      n.holder < 0 ||
      (n.scene.set && t > n.scene.set.from && t < n.scene.set.until) ||
      t > n.scene.shot ||
      M.acts.some((a: any) => a.by === "still" && t < a.free + 0.3 && t > a.free - 7)
    )
      continue;
    const h = n.holder < 11 ? 0 : 1,
      s = h ? -1 : 1;
    out.push({
      go: (n.ball.x - M.at(Math.max(0, t - 4)).ball.x) * s,
      bx: n.ball.x * s + 52.5,
      by: n.ball.z * s + 34,
      men: Array.from({ length: 22 }, (_, i) => i)
        .filter((i) => !M.sentOff(i, t))
        .map((i) => {
          const p = M.look(t, i);
          return {
            role: PLACE[M.roleAt(i, t)] ?? "?",
            own: (i < 11 ? 0 : 1) === h,
            x: p.x * s + 52.5,
            y: p.z * s + 34,
            vx: p.vx * s,
            vy: p.vz * s,
          };
        }),
    });
  }
  return out;
};
const [R, ...O] = await Promise.all([real(), ...(process.argv[2] ?? "2645363,2645397").split(",").map(ours)]),
  U = sum(collect(O.flat())),
  f = (v: number) => (v === undefined || Number.isNaN(v) ? "   -" : v.toFixed(v > 99 ? 0 : 1).padStart(5));
for (const side of ["has", "not"]) {
  console.log(
    `${side === "has" ? "own side has the ball" : "the other side has it"}: ours|real`.padEnd(42) +
      ["wide", "ahead", ...(side === "has" ? ["line"] : []), "near", "run", "walk"].map((h) => h.padStart(13)).join(""),
  );
  for (const r of ROLES)
    for (const t of ["mid", "mid fast", "last", "last fast"])
      if ((U[`n ${r} ${side} ${t} v`] ?? 0) > 60)
        console.log(
          `  ${r} ball in ${t}`.padEnd(26) +
            `${U[`n ${r} ${side} ${t} v`] ?? 0}`.padStart(8) +
            "        " +
            ["wide", "ahead", ...(side === "has" ? ["line"] : []), "near", "run", "walk"]
              .map((m) => `${f(U[`${r} ${side} ${t} ${m}`])}|${f(R[`${r} ${side} ${t} ${m}`])}`.padStart(13))
              .join(""),
        );
}
for (const s of ["has", "not"])
  for (const b of ["near", "own half", "far"])
    console.log(
      `  GK ${s} ball ${b}: metres out ${f(U[`GK ${s} ${b} out`])}|${f(R[`GK ${s} ${b} out`])}   running ${f(U[`GK ${s} ${b} fast`])}|${f(R[`GK ${s} ${b} fast`])} %`,
    );
console.log(`  ball comes up quickly: ours ${f(U.quick)} %, real ${f(R.quick)} %`);
