/**
 * The forecast files and what one possible match is made of. The server and the command that stages matches in advance
 * (stage.ts) both work from here, so both ask for exactly the same staging.
 */
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type {
  Award,
  Bracket,
  FixtureForecast,
  Heatmap,
  MatchReport,
  MatchTimeline,
  Photo,
  PlayerForecast,
  SeasonForecast,
  Squad,
} from "../contracts/forecast.ts";
import type { LiveState } from "../contracts/live.ts";
import { aimed, type Own, type Placement } from "../docs/design/night/aim.ts";
import { fillKinds, type Table } from "../docs/design/night/kinds.ts";
import type { Ev } from "../docs/design/night/match.ts";
import type { Traits } from "../docs/design/night/brain.ts";
import type { Gift } from "../docs/design/night/takeon.ts";
import { type Kept, lapsed, moved, pool, wasOf } from "./carry.ts";
import { type Kept as Staged, version } from "./staging.ts";
import { carried } from "./takes.ts";
import { type Drawing, lineupsOf, onThePitch, seated, type Sources } from "./match-data.ts";
import { drawMatch, type Settled } from "./src/match/sample.ts";
import { playedOf, type Played } from "./src/match/played.ts";
import { type Ready, toPlay } from "./standin.ts";
import { walker } from "./walk.ts";
import { badgeFile, PLAIN } from "./badge.ts";

export const here = basename(import.meta.dir) === ".built" ? resolve(import.meta.dir, "..") : import.meta.dir;
export const DATA = resolve(here, "../data");
const whole = (dir: string) =>
  ["season", "fixtures", "players", "reports", "bracket", "squads", "timelines"].every((f) =>
    existsSync(join(dir, `${f}.json`)),
  );
/** The pointer to the forecast that is published: a link that is switched in one step. FORECAST names another pointer, or a folder. */
export const PUBLISHED = process.env.FORECAST ? resolve(here, process.env.FORECAST) : join(DATA, "forecast/published");
/** What the forecast was made from, as the folder itself lists it. */
export type Credits = {
  note?: string;
  sources: { source: string; used_for: string; licence: string; licence_url?: string }[];
};
/* ---------- forecast files, re-read when they change on disk ---------- */
type Memo = Map<string, { at: number; value: unknown }>;
const shared: Memo = new Map();
export async function json<T>(path: string, fallback: T, memo: Memo = shared): Promise<T> {
  const f = Bun.file(path);
  if (!(await f.exists())) return fallback;
  const at = f.lastModified,
    hit = memo.get(path);
  if (hit?.at === at) return hit.value as T;
  try {
    const value = (await f.json()) as T;
    memo.set(path, { at, value });
    return value;
  } catch {
    return (hit?.value as T) ?? fallback;
  }
}
/** Everything the pages ask of one forecast folder. What was read is kept with the folder, so nothing of it outlives it or reaches another. */
function open(
  dir: string,
  /** The base this folder started from; only Live has one. */ from?: { F: { reports: () => Promise<MatchReport[]> } },
) {
  let plainClubs: { of: Sources["clubs"]; is: Sources["clubs"] } | null = null,
    take: { of: Sources["takeons"]; is: Sources["takeons"] } | null = null;
  const memo: Memo = new Map(),
    own = <T>(f: string, fallback: T) => json<T>(join(dir, `${f}.json`), fallback, memo);
  const F = {
    season: () => own<SeasonForecast>("season", null as never),
    fixtures: () => own<FixtureForecast[]>("fixtures", []),
    players: () => own<PlayerForecast[]>("players", []),
    bracket: () => own<Bracket>("bracket", null as never),
    timelines: () => own<MatchTimeline[]>("timelines", []),
    squads: () => own<Squad[]>("squads", []),
    heatmaps: () => own<Heatmap[]>("heatmaps", []),
    reports: () => own<MatchReport[]>("reports", []),
    credits: () => own<Credits | null>("credits", null),
    photos: () => json<Photo[]>(join(DATA, "photos.json"), []),
    clubs: async (): Promise<Sources["clubs"]> => {
      const all = await json<Sources["clubs"]>(join(DATA, "clubs.json"), []);
      if (!PLAIN) return all;
      if (plainClubs?.of !== all) plainClubs = { of: all, is: all.map((c) => ({ ...c, crest: badgeFile(c.slug) })) };
      return plainClubs.is;
    },
    kits: () => json<Sources["kits"]>(join(DATA, "kits.json"), {}),
    looks: () => json<Sources["looks"]>(join(DATA, "looks.json"), {}),
    physique: () => json<Sources["physique"]>(join(DATA, "physique.json"), []),
    traits: async () => (await json<{ men: Traits }>(join(DATA, "traits.json"), { men: {} })).men,
    /** Made for the base forecast, so Live gets the same men at its own minutes. */
    takeons: async (): Promise<Sources["takeons"]> => {
      const of = await json<Sources["takeons"]>(join(DATA, "takeons.json"), { matches: {} });
      if (!from) return of;
      if (take?.of !== of) take = { of, is: carried(of, await from.F.reports(), await F.reports()) };
      return take.is;
    },
    gifts: async () => (await json<{ men: Record<string, Gift> }>(join(DATA, "styles.json"), { men: {} })).men,
    scale: () => own<Sources["scale"]>("rating-scale", null),
    availability: () => own<Sources["availability"]>("availability", []),
    placement: () => json<Placement | null>(join(DATA, "placement.json"), null),
    awards: () => own<Award[] | null>("awards", null),
    shotsOf: () => json<Own | null>(join(DATA, "processed/own-shots.json"), null),
    maps: () => json<Sources["maps"]>(join(DATA, "player-maps.json"), { places: {}, finish: [], players: [] }),
  };

  const { walk } = walker();
  /**
   * The matches that can be watched at once, fixture by fixture. Live: whatever it keeps played out. The base: its first
   * drawing, which is stored for all of them before a base is published. Looked up again after ten minutes, so the seasons
   * made of them do not change under a visitor while more matches are being played out.
   */
  let seen: { at: number; map: Promise<Map<string, Ready[]>> } | null = null;
  const ready = () => {
    if (!seen || Date.now() - seen.at > 600e3) {
      const map = look();
      seen = { at: Date.now(), map };
      map.catch(() => (seen = null));
    }
    return seen.map;
  };
  async function look() {
    const map = new Map<string, Ready[]>(),
      of = (sample: number, tl: Drawing["tl"]): Ready => ({
        sample,
        home: tl.score.home,
        away: tl.score.away,
        goals: tl.events
          .filter((e) => e.type === "goal")
          .map((e) => ({
            t: e.t,
            side: e.side === "home" ? 0 : 1,
            player: e.player!,
            ...(e.assist ? { assist: e.assist } : {}),
          })),
      });
    for (const f of toPlay(await F.fixtures())) {
      let list: Ready[] = [];
      const clean = new Set<number>();
      if (held)
        for (const sample of [...new Set((await held.all(f.id)).map((k) => k.sample))].sort((a, b) => a - b)) {
          const k = await kept(f.id, sample);
          if (k) {
            list.push(of(sample, k.drawing.tl));
            if (!k.broken.length) clean.add(sample);
          }
        }
      if (!held) {
        const P = await drawn(f.id, 0, null);
        if (P) list.push(of(0, P.tl));
      }
      if (clean.size) list = list.filter((r) => clean.has(r.sample)); // one in which somebody still breaks a law is shown only while there is no other
      if (list.length) map.set(f.id, list);
    }
    return map;
  }
  /** Whole seasons to walk through, made of the matches that can be watched; the engine's own file or the stand-in alone only while there are none. */
  const season = async (n: number) => {
    const [season, fixtures, players, reports, can] = await Promise.all([
      F.season(),
      F.fixtures(),
      F.players(),
      F.reports(),
      ready(),
    ]);
    return walk(
      n,
      [join(dir, "journeys.json")],
      { season, fixtures, players, reports, ready: can },
      join(here, ".cache"),
    );
  };
  /** The match an example season shows, when it is one of those that can be watched at once. */
  const source = async (id: string, inSeason: number) => {
    const W = await season(inSeason),
      m = W?.matches.find((x) => x.id === id);
    return W && m?.d != null ? { sample: m.d, season: { n: W.season, of: W.of } } : null;
  };

  /** What happens in one possible match: the model's own while it has one, then drawn from its published chances, or the one a season settled. */
  async function drawn(id: string, sample: number, inSeason: number | null) {
    const [placement, fixtures, timelines, reports, squads, heatmaps, physique, maps, traits, takeons, gifts, kinds] =
      await Promise.all([
        F.placement(),
        F.fixtures(),
        F.timelines(),
        F.reports(),
        F.squads(),
        F.heatmaps(),
        F.physique(),
        F.maps(),
        F.traits(),
        F.takeons(),
        F.gifts(),
        json<Table | null>(join(DATA, "chance-kinds.json"), null),
      ]);
    const f = fixtures.find((x) => x.id === id),
      R = reports.find((x) => x.fixture_id === id);
    if (!f?.forecast || !R) return null;
    const stored = timelines.filter((t) => t.fixture_id === id),
      W = inSeason == null ? null : await season(inSeason),
      m = W?.matches.find((x) => x.id === id);
    const set: Settled | undefined = m && {
      home: m.s[0],
      away: m.s[1],
      goals: m.g.map(([t, side, p, a]) => ({
        t,
        side,
        player: W!.players[p]!,
        ...(a >= 0 ? { assist: W!.players[a]! } : {}),
      })),
    };
    const raw = set
      ? drawMatch(f, R, heatmaps, Number(id) * 100 + 90 + W!.season, set)
      : (stored[sample] ?? drawMatch(f, R, heatmaps, Number(id) * 100 + sample));
    const filled = kinds ? fillKinds(raw.events as Ev[], kinds, Number(id)) : { events: raw.events as Ev[], drawn: 0 },
      seed = Number(id) + sample * 7919 + (inSeason == null ? 0 : (inSeason + 1) * 104729),
      lineups = lineupsOf(raw, f, R, squads, seed);
    // where each shot ends is settled here, once: the staging and the page then work with the same list
    const there = raw.lineups ? filled.events : onThePitch(filled.events, lineups),
      events = placement ? aimed(there, placement, seed) : there,
      seats = seated(seed, { events, lineups, subs: raw.subs }, f, R, physique, maps, traits, {
        takeons,
        gifts,
        first: !from && raw === stored[0],
      });
    return {
      f,
      R,
      tl: { ...raw, events: events as typeof raw.events, lineups },
      ...seats,
      drawn: filled.drawn,
      given: stored.length,
      season: m ? { n: W!.season, of: W!.of } : null,
    };
  }
  type Drawn = NonNullable<Awaited<ReturnType<typeof drawn>>>;
  /** The same for a match of an example season, which is one of the drawings when it can be watched at once. */
  async function played(id: string, sample: number, inSeason: number | null): Promise<Drawn | null> {
    const at = inSeason == null ? null : await source(id, inSeason);
    if (!at) return drawn(id, sample, inSeason);
    const k = await kept(id, at.sample);
    if (!k) {
      const P = await drawn(id, at.sample, null);
      return P && { ...P, season: at.season };
    }
    const { patience: _p, sample: _s, ...rest } = k.drawing,
      [fixtures, reports] = await Promise.all([F.fixtures(), F.reports()]);
    return {
      ...rest,
      f: fixtures.find((x) => x.id === id)!,
      R: reports.find((x) => x.fixture_id === id)!,
      season: at.season,
    } as Drawn;
  }
  /** Which forecast an answer came from, read from the folder and what is in it: a page that meets another one starts again. */
  const mark = () => Bun.hash(`${dir} ${Bun.file(join(dir, "season.json")).lastModified}`).toString(36);
  /** Matches that were played out before, for this forecast or an earlier one (carry.ts). Only Live has them; the base is never drawn anew. */
  const held = from ? pool(join(dirname(dir), "pool")) : null;
  async function kept(id: string, sample: number): Promise<{ drawing: Drawing; broken: string[] } | null> {
    const all = held ? (await held.all(id)).filter((k) => k.sample === sample && k.code === version()) : [];
    if (!all.length) return null;
    const [fixtures, reports] = await Promise.all([F.fixtures(), F.reports()]),
      f = fixtures.find((x) => x.id === id),
      R = reports.find((x) => x.fixture_id === id);
    if (!f?.forecast || !R) return null;
    const k = all.find((x) => !lapsed(x, f, R));
    return k
      ? {
          broken: k.broken,
          drawing: {
            ...k.drawing,
            sample,
            tl: { ...k.drawing.tl, win_probability: moved(k.drawing.tl.win_probability, f.forecast) },
          },
        }
      : null;
  }
  return { dir, F, season, source, ready, played, kept, mark };
}
export type Model = ReturnType<typeof open>;

let shown: Model | null = null,
  half = "";
/**
 * The forecast that is published now. The pointer is read again for every question, and one question is answered from the
 * folder it led to when it was asked, so an answer never holds two versions. While a new folder is not whole the last one stays.
 */
export async function base(): Promise<Model> {
  const dir = await realpath(PUBLISHED).catch(() => null);
  if (dir && shown?.dir === dir) return shown;
  if (dir && whole(dir)) {
    shown = open(dir);
    half = "";
    console.log(`forecast: ${dir}`);
    return shown;
  }
  if (!shown) throw new Error(`${PUBLISHED} does not lead to a whole forecast`);
  if (half !== String(dir))
    console.warn(`${PUBLISHED} leads to ${dir ?? "nothing"}, which is not whole. Still showing ${shown.dir}.`);
  half = String(dir);
  return shown;
}

/** The live forecast (contracts/live.ts), while there is a whole one that started from the base shown here. LIVE points a test at a folder of its own. */
const LIVE = process.env.LIVE ? resolve(here, process.env.LIVE) : join(DATA, "forecast/live/latest");
let kept: Model | null = null,
  told = "";
export async function live(from: Model): Promise<(Model & { state: LiveState }) | null> {
  // latest is switched in one step, so one question is answered from one dated folder, whatever happens meanwhile
  const dir = await realpath(LIVE).catch(() => null),
    state = dir && whole(dir) ? await json<LiveState | null>(join(dir, "live.json"), null) : null;
  if (!dir || !state) return null;
  const why =
    state.base.id !== basename(from.dir)
      ? `it started from ${state.base.id}, the base here is ${basename(from.dir)}`
      : state.test && !process.env.LIVE
        ? "it is marked as a test"
        : "";
  if (why) {
    if (told !== why) console.warn(`The live forecast is not shown: ${why}.`);
    told = why;
    return null;
  }
  if (kept?.dir !== dir) kept = open(dir, from);
  return { ...kept!, state };
}
/** Puts a match that has been played out among those Live keeps. */
export function keep(
  P: NonNullable<Awaited<ReturnType<Model["played"]>>>,
  done: Staged,
  sample: number,
  dir: string,
): Promise<boolean> {
  const { f, R, ...drawn } = P,
    k: Kept = {
      code: version(),
      from: basename(dir),
      sample,
      was: wasOf(P.tl, f, R),
      broken: done.broken,
      drawing: { ...drawn, patience: done.patience, sample },
    };
  return pool(join(dirname(LIVE), "pool")).add(f.id, k);
}
/** What the staging of such a match depends on, and nothing else. */
export const jobOf = (P: NonNullable<Awaited<ReturnType<Model["played"]>>>): Played =>
  playedOf(P, P.R.home.players, P.R.away.players);
