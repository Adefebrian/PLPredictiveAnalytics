/**
 * Opens fixtures the way the match screen does, without a browser: data, drawing, staging, live figures and analysis text.
 *   bun tools/check-matches.ts [port] [part/parts] [season]      0/12 is every twelfth fixture; the server must be running
 *   bun tools/check-matches.ts 3417 2645349,2647515              these fixtures, one line for each
 * Every match is also held against the Laws of the Game (docs/design/night/laws.ts), and every man's take-ons, tackles and
 * interceptions against what the drawing gave him.
 */
import { analysisHtml } from "../../docs/design/night/analysis.ts";
import { focusHtml } from "../../docs/design/night/focus.ts";
import { createLive } from "../../docs/design/night/live.ts";
import { inspect } from "../../docs/design/night/laws.ts";
import type { Screen } from "../match-data.ts";
import { play } from "../src/match/play.ts";
import { playedOf } from "../src/match/played.ts";

const which = process.argv[3] ?? "0/12",
  ids = which.includes("/") ? null : which.split(","),
  [part, parts] = (ids ? "0/1" : which).split("/").map(Number) as [number, number],
  at = `http://localhost:${process.argv[2] ?? 3417}`,
  season = process.argv[4],
  get = async (p: string) => (await fetch(at + p)).json();
const all = ((await get("/api/fixtures")) as { id: string }[]).filter((f, i) =>
  ids ? ids.includes(f.id) : i % parts === part,
);
const bad = new Map<string, string[]>(),
  notes = new Map<string, number>(),
  say = (k: string, id: string) => bad.set(k, [...(bad.get(k) ?? []), id]);
let scenes = 0,
  slowest = 0,
  told = 0,
  laws = 0,
  men = 0,
  wrong = 0;
for (const f of all) {
  try {
    const t0 = performance.now(),
      [d, x] = await Promise.all([
        get(`/api/night/${f.id}`),
        get(`/api/night/${f.id}/0?alone${season ? `&season=${season}` : ""}`),
      ]);
    slowest = Math.max(slowest, performance.now() - t0);
    if (!d.screen || !x) {
      say("no screen data", f.id);
      continue;
    }
    const D = { ...d.screen, ...x } as Screen;
    for (const n of D.kitNotes) notes.set(n, (notes.get(n) ?? 0) + 1);
    const html = analysisHtml(D) + focusHtml(D),
      plain = html.replace(/<[^>]*>/g, " ");
    for (const w of ["undefined", "NaN", "null", "[object"]) if (html.includes(w)) say(`text says ${w}`, f.id);
    if (/(^|[^\d.])0(\.0+)?%/.test(plain.replace(/(^|\s)0%\s+(\d+% *)+/g, " "))) say("prints 0%", f.id);
    if (D.eleven.some((e) => e.length !== 11 || new Set(e.map((p) => p.player)).size !== 11))
      say("not eleven men", f.id);
    if (!D.patience) say("no staging sent", f.id);
    const M = play(playedOf(D, D.players.home!, D.players.away!), D.patience),
      L = createLive(D, M);
    scenes += M.scenes.length;
    for (let i = 0; i <= 20; i++) {
      const m = M.at((M.total * i) / 20);
      if (m.men.some((p) => !Number.isFinite(p.x + p.z)) || !Number.isFinite(m.ball.x + m.ball.y + m.ball.z)) {
        say("a position is not a number", f.id);
        break;
      }
    }
    const end = M.at(M.total).score,
      H = L.tally(90, "home"),
      A = L.tally(90, "away"),
      of = (s: string, t: string) => D.tl.events.filter((e) => e.side === s && e.type === t).length;
    if (end[0] !== D.tl.score.home || end[1] !== D.tl.score.away) say("final score differs", f.id);
    if (H.goals !== end[0] || A.goals !== end[1]) say("live goals differ", f.id);
    if (H.corners !== of("home", "corner") || A.yellow !== of("away", "yellow")) say("live counts differ", f.id);
    if (!(L.held(90) > 15 && L.held(90) < 85)) say("possession out of range", f.id);
    told += H.touches + A.touches;
    const broken = inspect(M);
    laws += broken.length;
    for (const b of broken) say(`law broken: ${b.law}, by ${b.by.toFixed(2)} at ${M.minuteAt(b.t).toFixed(0)}'`, f.id);
    let off = 0,
      seen = 0;
    const same = (ok: boolean, what: string) => {
      seen++;
      if (!ok) {
        off++;
        say(what, f.id);
      }
    };
    for (const s of ["home", "away"] as const)
      for (const x of (D.tl.lineups?.[s] ?? []) as { player: string; tackles_won?: number; interceptions?: number }[])
        if (x.tackles_won != null) {
          const v = L.tally(200, s, x.player);
          same(
            v.tackles === x.tackles_won && v.cuts === x.interceptions,
            `${x.player} has other tackles or interceptions than the forecast`,
          );
        }
    for (const q of D.takes) {
      const v = L.tally(200, q.side ? "away" : "home", q.player);
      same(v.takes === q.tried && v.past === q.won, `${q.player} has other take-ons than drawn`);
    }
    men += seen;
    wrong += off;
    if (ids)
      console.log(
        `${f.id} ${D.home.short} v ${D.away.short} ${end.join("-")}: ${broken.length} laws broken, ${seen} counts held against the forecast, ${off} differ; ${M.pasts.size} take-ons past a man, ${M.saves.length} saves, ${M.duels.length} of ${D.works.length} duels played out`,
      );
  } catch (e) {
    say(`throws: ${(e as Error).message.slice(0, 90)}`, f.id);
  }
}
console.log(
  `${all.length} fixtures, ${(scenes / all.length).toFixed(1)} scenes and ${(told / all.length).toFixed(0)} touches on average, slowest answer ${slowest.toFixed(0)} ms. Laws broken: ${laws}. Counts of single men held against the forecast: ${men}, different: ${wrong}.`,
);
for (const [k, v] of bad) console.log(`${k}: ${v.length}, such as ${v.slice(0, 4).join(", ")}`);
console.log([...notes].map(([k, v]) => `${v}x ${k}`).join("\n"));
