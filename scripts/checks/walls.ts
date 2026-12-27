// Every wall on a built page: when, how high the ball is as it passes, and how far from the nearest man in it.
import { stageMatch } from "../../docs/design/night/match.ts";
const D = JSON.parse((await Bun.file(process.argv[2]!).text()).match(/id="data">(.*?)<\/script>/s)![1]!);
const M = stageMatch(
  D.tl.events,
  D.eleven,
  new Map([...D.players.home, ...D.players.away].map((p: any) => [p.player, p.position])),
  D.patience,
  D.forms,
  D.subs,
  D.works ?? [],
  D.traits ?? {},
) as any;
for (const s of M.scenes) {
  const q = s.set;
  if (!q?.wall?.size) continue;
  const w = [...q.wall] as number[],
    out: string[] = [];
  let best = 9,
    at = 0,
    y = 0,
    who = -1;
  for (let t = q.kick; t < q.kick + 1.2; t += 1 / 120) {
    const b = M.ballOnly(t);
    for (const i of w) {
      const p = M.look(t, i),
        d = Math.hypot(p.x - b.x, p.z - b.z);
      if (d < best) {
        best = d;
        at = t;
        y = b.y;
        who = i;
      }
    }
  }
  console.log(
    q.kind,
    "kick",
    q.kick.toFixed(2),
    "wall",
    w.join(","),
    "passes",
    (at - q.kick).toFixed(2),
    "s later,",
    best.toFixed(2),
    "m from",
    who,
    "at height",
    y.toFixed(2),
    "goal",
    !!s.goal,
    "saved",
    !!s.saved,
  );
}
