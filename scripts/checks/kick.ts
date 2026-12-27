import { stageMatch } from "../../docs/design/night/match.ts";
import { inspect } from "../../docs/design/night/laws.ts";
const D = JSON.parse((await Bun.file(process.argv[2]!).text()).match(/id="data">(.*?)<\/script>/s)![1]!);
const M = stageMatch(
  D.tl.events,
  D.eleven,
  new Map([...D.players.home, ...D.players.away].map((p: any) => [p.player, p.position])),
  undefined,
  D.forms,
  D.subs,
) as any;
console.log("breaches", inspect(M).length, "total s", M.total.toFixed(0));
let last = -1,
  back = 0;
for (let t = 0; t < M.total; t += 0.05) {
  const m = M.minuteAt(t);
  if (m < last - 1e-9) back++;
  last = m;
}
console.log("clock ever runs backwards:", back, "ends at", last.toFixed(2));
for (const k of M.kicks) {
  const f = M.at(k.at - 0.05),
    men = Array.from({ length: 22 }, (_, i) => M.look(k.at, i)),
    out = men.filter((m: any, i: number) => (i < 11 ? m.x : -m.x) > 0.45 && Math.hypot(m.x, m.z) > 1.5).length;
  const nxt = M.scenes.find((s: any) => s.shot > k.at);
  console.log(
    `${k.minute}' kick at ${k.at.toFixed(1)}s by side ${k.side}, ball ${f.ball.x.toFixed(2)},${f.ball.z.toFixed(2)}, clock ${M.minuteAt(k.at).toFixed(2)}, one second later ${M.minuteAt(k.at + 1).toFixed(2)}, men beyond halfway ${out}, next: ${nxt?.kind} at ${nxt?.ev.t.toFixed(1)}' (${nxt?.shot.toFixed(1)}s)`,
  );
}
