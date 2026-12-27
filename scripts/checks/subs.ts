// Stages real fixtures with their substitutions and checks the law and the pictures. bun subs.ts <ids,comma>
import { stageMatch } from "../../docs/design/night/match.ts";
import { inspect, summary } from "../../docs/design/night/laws.ts";
import { ready, subsOf } from "../../docs/design/night/ready.ts";
import { aimed } from "../../docs/design/night/aim.ts";
import { fillKinds } from "../../docs/design/night/kinds.ts";
const VERSION = (await import("node:fs"))
  .realpathSync(new URL("../../data/forecast/published", import.meta.url).pathname)
  .split("/")
  .pop(); // which forecast the kept matches come from
const PLACED = await Bun.file(Bun.fileURLToPath(new URL("../../data/placement.json", import.meta.url))).json();
const R = Bun.fileURLToPath(new URL("../../", import.meta.url)),
  j = async (p: string) => (await Bun.file(R + p).json()) as any;
const [phys, kinds] = await Promise.all([j("data/physique.json"), j("data/chance-kinds.json")]);
const slim = async (id: string) => {
  const c = Bun.file(import.meta.dir + `/fx-${VERSION}-${id}.json`);
  if (await c.exists()) return (await c.json()) as any;
  const [a, b, d] = await Promise.all([
    j("data/forecast/published/fixtures.json"),
    j("data/forecast/published/reports.json"),
    j("data/forecast/published/timelines.json"),
  ]);
  const o = {
    f: a.find((x: any) => x.id === id),
    r: b.find((x: any) => x.fixture_id === id),
    tl: d.find((x: any) => x.fixture_id === id),
  };
  await Bun.write(import.meta.dir + `/fx-${VERSION}-${id}.json`, JSON.stringify(o));
  return o;
};
for (const id of process.argv[2]!.split(",")) {
  const { f, r, tl } = await slim(id),
    ev = aimed(fillKinds(tl.events, kinds, Number(id)).events, PLACED, Number(id)) as any[],
    P = [...r.home.players, ...r.away.players],
    body = new Map(phys.filter((p: any) => p.club === f.home || p.club === f.away).map((p: any) => [p.player, p])),
    about = (m: string) => {
      const p = P.find((x: any) => x.player === m),
        b = body.get(m) as any;
      return { height: b?.height_cm, foot: b?.foot, score: p?.score, assist: p?.assist };
    };
  const { eleven, forms } = ready({
      events: ev,
      lineups: tl.lineups,
      formations: f.forecast.formations,
      about,
      seed: Number(id),
    }),
    subs = subsOf(tl.lineups, ev, tl.subs),
    t0 = performance.now(),
    M = stageMatch(ev, eleven as any, new Map(P.map((p: any) => [p.player, p.position])), undefined, forms, subs),
    ms = Math.round(performance.now() - t0);
  console.log(
    `\n${id} ${f.home} v ${f.away}: ${subs.length} drawn, ${M.swaps.length} staged, ${M.swaps.filter((w) => w.seen).length} filmed, ${Math.round(M.total)} s, ${ms} ms | laws: ${summary(inspect(M)) || "nothing wrong"}`,
  );
  if (process.env.WHY)
    for (const b of inspect(M)) {
      const q = M.acts[b.act]!,
        k = M.scenes.findLastIndex((x) => x.start <= b.t),
        sc = M.scenes[k]!,
        m = M.look(b.t, b.who),
        v = M.acts
          .slice(Math.max(0, b.act - 3), b.act + 3)
          .map((a: any, i: number) => `${a.who}:${a.by}:${a.recv.toFixed(1)}-${a.free.toFixed(1)}:${a.out}`);
      console.log(
        "  ",
        b.law,
        "who",
        b.who,
        "by",
        b.by.toFixed(2),
        "t",
        b.t.toFixed(2),
        "at",
        m.x.toFixed(1),
        m.z.toFixed(1),
        "v",
        m.vx.toFixed(1),
        m.vz.toFixed(1),
        "ball",
        q.b.x.toFixed(1),
        q.b.z.toFixed(1),
        "act",
        b.act,
        "scene",
        k,
        sc.kind,
        sc.ev.type,
        sc.start.toFixed(1),
        "wait",
        M.patience.wait[b.act] ?? 0,
        "|",
        v.join(" "),
      );
    }
  // every man the draw names is the one who has that place when he acts
  let wrong = 0;
  for (const s of M.scenes) for (const c of s.cast) if (M.nameAt(c.i, s.shot - 0.5) !== c.name) wrong++;
  let early = 0,
    late = 0,
    far = 0,
    jump = 0,
    gap = 0;
  for (const g of M.guests) {
    const w = g.swap,
      b = M.look(w.at - 0.05, w.i),
      a = M.look(w.at + 0.02, w.i),
      h = g.coming.at(w.at),
      o = g.going.at(w.at);
    if (Math.abs(b.z) < 34) early++;
    far = Math.max(far, Math.hypot(h.x - a.x, h.z - a.z));
    gap = Math.max(gap, Math.hypot(o.x - b.x, o.z - b.z));
    const next = M.acts.find((q) => q.free > w.at && q.by !== "new" && q.recv >= w.from)!;
    if (next && next.free < w.at) late++;
    if (Math.abs(M.minuteAt(w.at) - w.t) > 6) jump++;
    if (process.argv[3])
      console.log(
        `  ${w.t}' ${w.off} -> ${w.on} place ${w.i} from ${w.from.toFixed(1)} at ${w.at.toFixed(1)} leaves at ${b.x.toFixed(1)},${b.z.toFixed(1)} v ${Math.hypot(b.vx, b.vz).toFixed(1)}; clock ${M.minuteAt(w.at).toFixed(1)}; ball struck again ${next?.free.toFixed(1)}`,
      );
  }
  let leap = 0;
  for (let t = 1; t < M.total - 1; t += 1 / 60)
    for (let i = 0; i < 22; i++) {
      if (M.swaps.some((w) => w.i === i && w.seen && Math.abs(w.at - t) < 0.06)) continue;
      const a = M.look(t, i),
        b = M.look(t + 1 / 60, i),
        d = Math.hypot(a.x - b.x, a.z - b.z) * 60;
      if (d > 11) {
        leap++;
        if (process.env.LEAP)
          console.log(
            "   leap",
            t.toFixed(2),
            "man",
            i,
            M.nameAt(i, t),
            "speed",
            d.toFixed(1),
            "said",
            Math.hypot(a.vx, a.vz).toFixed(1),
            "at",
            a.x.toFixed(1),
            a.z.toFixed(1),
            "scene",
            M.scenes.findLastIndex((x) => x.start <= t),
            "swaps",
            M.swaps
              .filter((w) => Math.abs(w.at - t) < 15)
              .map((w) => w.i + "@" + w.at.toFixed(1) + (w.seen ? "" : " unseen"))
              .join(","),
            "kick",
            M.kicks.map((k: any) => k.at.toFixed(1)).join("/"),
          );
      }
    }
  console.log(
    `  cast in the wrong place ${wrong}; came on before the other was off ${early}; ball played too soon ${late}; handover gap in ${far.toFixed(2)} m out ${gap.toFixed(2)} m; clock more than 6 min off ${jump}; body faster than 11 m/s ${leap}`,
  );
}
