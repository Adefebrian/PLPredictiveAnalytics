// How far each substitution on the pitch is from its minute in the draw. subgap.ts part parts count
import { stageMatch } from "../../docs/design/night/match.ts";
import { ready, subsOf } from "../../docs/design/night/ready.ts";
import { aimed } from "../../docs/design/night/aim.ts";
import { fillKinds } from "../../docs/design/night/kinds.ts";
const R = Bun.fileURLToPath(new URL("../../", import.meta.url)),
  j = async (p: string) => (await Bun.file(R + p).json()) as any,
  [part, parts, count] = process.argv.slice(2).map(Number) as [number, number, number];
const [fx, rp, tls, kinds, PLACED] = await Promise.all([
  j("data/forecast/published/fixtures.json"),
  j("data/forecast/published/reports.json"),
  j("data/forecast/published/timelines.json"),
  j("data/chance-kinds.json"),
  j("data/placement.json"),
]);
const t0 = Date.now(),
  out: any[] = [];
for (let k = part; k < count * 7; k += parts) {
  if (k % 7 >= 1 && k % 7 !== part % 7) continue;
  if (Date.now() - t0 > 75000) break;
  const tl = tls[(k * 13) % tls.length],
    id = tl.fixture_id,
    f = fx.find((x: any) => x.id === id),
    r = rp.find((x: any) => x.fixture_id === id),
    ev = aimed(fillKinds(tl.events, kinds, Number(id)).events, PLACED, Number(id)) as any[],
    P = [...r.home.players, ...r.away.players],
    about = (m: string) => {
      const p = P.find((x: any) => x.player === m);
      return { score: p?.score, assist: p?.assist };
    };
  const { eleven, forms } = ready({
      events: ev,
      lineups: tl.lineups,
      formations: f.forecast.formations,
      about,
      seed: Number(id),
    } as any),
    subs = subsOf(tl.lineups, ev, tl.subs),
    M = stageMatch(ev, eleven as any, new Map(P.map((p: any) => [p.player, p.position])), undefined, forms, subs);
  for (const w of M.swaps) out.push(+(M.minuteAt(w.at) - w.t).toFixed(2));
}
console.log(JSON.stringify(out));
