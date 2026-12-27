/**
 * The matches that have been played out on the pitch, kept from one live forecast to the next.
 *
 * Playing a match out takes most of a minute. A new forecast after every round moves a match by a fraction of a point, and
 * drawn anew each time almost none of its matches would ever be ready to watch in 3D. So a match that has been played out
 * stays, for as long as it is still a possible match of the forecast that is shown:
 *   - its score is let through with the chance it has now over the chance it had when it was drawn. A score that has become
 *     less likely is dropped exactly as often as it should be, so the scores people watch stay spread as the forecast says;
 *   - everyone in it is still in the squad and in the same position, and nobody has become clearly less likely to play.
 * Any other match is drawn from the new numbers. The chances shown beside a kept match, minute by minute, start from the new ones.
 *
 * One file per match, <live>/pool/<match>.json. It travels with the state of live mode (scripts/live/cloud.ts).
 */
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import type { FixtureForecast, MatchTimeline } from "../contracts/forecast.ts";
import type { Drawing } from "./match-data.ts";

/** How far a man's chance to start, or to play at all, may have fallen before a match with him in it is no longer shown. */
const FALL = 0.2;
const SIDES = ["home", "away"] as const;
type Team = { players: { player: string; position?: string | null; starts?: number; plays?: number }[] };
export type Report = Record<(typeof SIDES)[number], Team>;
/** What the match was drawn from: the chance of its score, and of everyone in it his position, his chance to start and to play. */
type Was = {
  score: number;
  men: Record<(typeof SIDES)[number], Record<string, [position: string, starts: number, plays: number]>>;
};
export type Kept = {
  /** The staging code it was played out with; any other would play it differently. */ code: string;
  /** The forecast it was drawn from. */ from: string;
  sample: number;
  was: Was;
  broken: string[];
  drawing: Drawing;
};

const chanceOf = (f: FixtureForecast, s: MatchTimeline["score"]) => f.forecast?.grid[s.home]?.[s.away] ?? 0;
export function wasOf(tl: Drawing["tl"], f: FixtureForecast, R: Report): Was {
  const of = (side: (typeof SIDES)[number]) =>
    Object.fromEntries(
      tl.lineups[side].map(({ player }) => {
        const p = R[side].players.find((x) => x.player === player);
        return [player, [p?.position ?? "", p?.starts ?? 0, p?.plays ?? 0] as [string, number, number]];
      }),
    );
  return { score: chanceOf(f, tl.score), men: { home: of("home"), away: of("away") } };
}
/** Always the same number for the same drawing, evenly spread from 0 to 1. */
const lot = (name: string) => Number(Bun.hash(name) % 1_000_003n) / 1_000_003;
/** Why a kept match cannot stand for this forecast any more; empty while it can. */
export function lapsed(k: Kept, f: FixtureForecast, R: Report): string {
  const { tl } = k.drawing;
  if (!(k.was.score > 0) || lot(`${k.from}:${f.id}:${k.sample}`) >= chanceOf(f, tl.score) / k.was.score) return "score";
  for (const side of SIDES)
    for (const m of tl.lineups[side]) {
      const now = R[side].players.find((x) => x.player === m.player),
        [position, starts, plays] = k.was.men[side][m.player] ?? ["", 0, 0];
      if (!now) return `${m.player} has gone`;
      if ((now.position ?? "") !== position) return `${m.player} plays elsewhere`;
      if ((m.on === 0 ? starts - (now.starts ?? 0) : plays - (now.plays ?? 0)) > FALL)
        return `${m.player} is less likely to play`;
    }
  return "";
}
/** The chances of each minute, moved from where they started to where they start now. At the end only what happened counts, so the shift fades with the time left. */
export function moved(
  curve: MatchTimeline["win_probability"],
  to: { home: number; draw: number; away: number },
): MatchTimeline["win_probability"] {
  const from = curve[0];
  if (!from || !(from.home > 0 && from.draw > 0 && from.away > 0)) return curve;
  const last = curve.at(-1)!.t || 90;
  return curve.map((c) => {
    const left = 1 - c.t / last,
      [h, d, a] = (["home", "draw", "away"] as const).map((k) => c[k] * (to[k] / from[k]) ** left) as [
        number,
        number,
        number,
      ],
      sum = h + d + a,
      r = (v: number) => +(v / sum).toPrecision(5);
    return { t: c.t, home: r(h), draw: r(d), away: r(a) };
  });
}

/** How many played-out versions of one drawing are kept: when the oldest does not fit any more, a later one may. */
const DEEP = 3;
export function pool(dir: string) {
  const known = new Map<string, { at: number; all: Kept[] }>(),
    path = (id: string) => join(dir, `${id}.json`);
  const all = async (id: string): Promise<Kept[]> => {
    const file = Bun.file(path(id));
    if (!(await file.exists())) return [];
    const had = known.get(id);
    if (had?.at === file.lastModified) return had.all;
    const v = (await file.json()) as Kept[];
    known.set(id, { at: file.lastModified, all: v });
    return v;
  };
  const add = async (id: string, k: Kept) => {
    const had = await all(id);
    if (had.some((x) => x.code === k.code && x.from === k.from && x.sample === k.sample)) return false;
    const same = had.filter((x) => x.code === k.code && x.sample === k.sample),
      rest = had.filter((x) => x.code === k.code && x.sample !== k.sample);
    await mkdir(dir, { recursive: true });
    await Bun.write(`${path(id)}.new`, JSON.stringify([...rest, ...same.slice(1 - DEEP), k]));
    await rename(`${path(id)}.new`, path(id));
    known.delete(id);
    return true;
  };
  return { all, add };
}
