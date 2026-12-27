// The numbers in the panel against what is played on the pitch: every tackle won and ball cut out that is seen must raise the count at that moment,
// and at the end each man must have exactly what the forecast gave him. counts.ts page.html
import { stageMatch } from "../../docs/design/night/match.ts";
import { createLive } from "../../docs/design/night/live.ts";
const D = JSON.parse((await Bun.file(process.argv[2]!).text()).match(/id="data">(.*?)<\/script>/s)![1]!),
  place = new Map<string, string>([...D.players.home, ...D.players.away].map((p: any) => [p.player, p.position]));
const M = stageMatch(
    D.tl.events,
    D.eleven,
    place,
    D.patience ?? undefined,
    D.forms ?? null,
    D.subs ?? [],
    D.works ?? [],
    D.traits ?? {},
    D.takes ?? [],
    D.gifts ?? {},
  ) as any,
  L = createLive(D, M) as any;
let late = 0,
  wrong = 0,
  men = 0;
for (const d of M.duels) {
  const m = M.minuteAt(d.t),
    s = d.side ? "away" : "home",
    k = d.kind === "tackle" ? "tackles" : d.kind === "past" ? "past" : "cuts";
  if (d.counted && L.tally(m + 1e-6, s, d.player)[k] - L.tally(m - 0.02, s, d.player)[k] < 1) late++;
  if (d.stopped) {
    const o = d.side ? "home" : "away";
    if (L.tally(m + 1e-6, o, d.stopped).takes - L.tally(m - 0.02, o, d.stopped).takes < 1) late++;
  }
}
for (const s of ["home", "away"])
  for (const x of D.tl.lineups[s] ?? []) {
    const v = L.tally(200, s, x.player);
    if (!("tackles_won" in x)) continue;
    men++;
    if (v.tackles !== x.tackles_won || v.cuts !== x.interceptions) wrong++;
  }
for (const q of D.takes ?? []) {
  const v = L.tally(200, q.side ? "away" : "home", q.player);
  men++;
  if (v.takes !== q.tried || v.past !== q.won) {
    wrong++;
    console.log("take-ons", q.player, v.takes, v.past, "drawn", q.tried, q.won);
  }
}
console.log(
  `${process.argv[2]!.split("/").at(-1)}: ${M.duels.length} duels played out of ${D.works.length}, ${late} not counted at the moment they are seen; ${men} men, ${wrong} with another total than the forecast`,
);
