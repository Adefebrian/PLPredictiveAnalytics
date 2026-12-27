// The page restages the match from the saved waits. Is it the same match, and how long does it take?
import { stageMatch } from "../../docs/design/night/match.ts";
const D = JSON.parse((await Bun.file(process.argv[2]!).text()).match(/id="data">(.*?)<\/script>/s)![1]!),
  pos = new Map<string, string>([...D.players.home, ...D.players.away].map((p: any) => [p.player, p.position]));
const a0 = performance.now(),
  A = stageMatch(
    D.tl.events,
    D.eleven,
    pos,
    undefined,
    D.forms,
    D.subs,
    D.works ?? [],
    D.traits ?? {},
    D.takes ?? [],
    D.gifts ?? {},
  ) as any,
  a1 = performance.now(),
  B = stageMatch(
    D.tl.events,
    D.eleven,
    pos,
    D.patience,
    D.forms,
    D.subs,
    D.works ?? [],
    D.traits ?? {},
    D.takes ?? [],
    D.gifts ?? {},
  ) as any,
  b1 = performance.now();
let far = 0,
  ball = 0;
for (let t = 0; t < Math.min(A.total, B.total); t += 0.25) {
  for (let i = 0; i < 22; i++) {
    const p = A.look(t, i),
      q = B.look(t, i);
    far = Math.max(far, Math.hypot(p.x - q.x, p.z - q.z));
  }
  const p = A.ballOnly(t),
    q = B.ballOnly(t);
  ball = Math.max(ball, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
}
console.log(
  "from scratch",
  Math.round(a1 - a0),
  "ms, replay",
  Math.round(b1 - a1),
  "ms, men differ by",
  far.toFixed(4),
  "m, ball",
  ball.toFixed(4),
  "m, waits",
  JSON.stringify(D.patience).length,
  "bytes, seconds",
  Math.round(A.total),
);
