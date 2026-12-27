/** Typed access to the forecast slices the server hands out. */
import type {
  Bracket,
  ClubForecast,
  Competition,
  FixtureForecast,
  Heatmap,
  MatchReport,
  MatchTimeline,
  Photo,
  PlayerForecast,
  ReportPlayer,
  SeasonForecast,
  Squad,
} from "../../../contracts/forecast.ts";
import type { Drawing, Screen, Week } from "../../match-data.ts";
import type { Walk } from "../../walk.ts";
import type { Tries } from "../../takes.ts";
import type { Progress } from "../../staging.ts";
import type { Awards } from "../../awards.ts";
import type { Best, Rated } from "../../ratings.ts";
import type { Credits } from "../../forecast.ts";
import { ask, same } from "./live.ts";
import { again, FILES } from "./where.ts";

export type ClubInfo = {
  slug: string;
  name: string;
  short_name: string;
  code: string;
  competition: Competition;
  ground: string;
  city: string;
  capacity: number;
  crest: string;
};
export type Season = { season: SeasonForecast; clubs: ClubInfo[]; bracket: Bracket; weeks: Week[] };
export type FixtureLite = {
  id: string;
  competition: Competition;
  matchweek: number;
  kickoff_utc: string;
  home: string;
  away: string;
  p: [number, number, number] | null;
  likeliest: { home: number; away: number; p: number } | null;
  sampled: boolean;
  /** The real score, once it has been played. */ score?: [number, number];
};
export type { Walk, WalkMatch, Goal, Leader } from "../../walk.ts";
/** Everything about one fixture that does not depend on which drawing of it is shown. */
export type NightData = {
  /** The drawings of it that can be watched at once. */ ready: number[];
  screen: Omit<Screen, keyof Drawing> | null;
  fixture: {
    id: string;
    home: string;
    away: string;
    kickoff_utc: string;
    score: { home: number; away: number } | null;
  };
};
export type ClubFixture = {
  id: string;
  matchweek: number;
  kickoff_utc: string;
  home: string;
  away: string;
  status: "played" | "scheduled";
  score?: { home: number; away: number };
  p: [number, number, number] | null;
  leverage: { club: string; event: string; swing: number }[] | null;
  sampled: boolean;
};
export type ClubData = {
  club: ClubForecast;
  squad: Squad | null;
  players: ClubPlayer[];
  photos: Photo[];
  fixtures: ClubFixture[];
  /** The club's next match, and what each man is expected to do in it. */ next: {
    id: string;
    against: string;
    side: "home" | "away";
    kickoff_utc: string;
    men: (ReportPlayer & { tries: Tries | null })[];
  } | null;
};
/** `rated`: his average over the matches left. `best`: his chance of being player of the season, Premier League only. */
export type ClubPlayer = PlayerForecast & { rated: Rated | null; best: number | null };
export type BestMan = Best & { photo: Photo | null };

const memo = new Map<string, Promise<unknown>>();
function get<T>(url: string): Promise<T> {
  let hit = memo.get(url) as Promise<T> | undefined;
  if (!hit) {
    hit = ask(url).then((r) => {
      if (!r.ok) {
        if (FILES && r.status === 404 && again()) return new Promise<T>(() => {});
        throw new Error(`${url}: ${r.status}`);
      }
      same(r);
      return r.json() as Promise<T>;
    });
    hit.catch(() => memo.delete(url));
    memo.set(url, hit);
  }
  return hit;
}
let info = new Map<string, ClubInfo>();
export const loadSeason = async () => {
  const s = await get<Season>("/api/season");
  if (!info.size) info = new Map(s.clubs.map((c) => [c.slug, c]));
  return s;
};
export const loadFixtures = () => get<FixtureLite[]>("/api/fixtures");
/** The whole season, played matches included. */
export const loadCalendar = () => get<FixtureLite[]>("/api/fixtures?all");
/** An address may name an example season that is no longer there: how many there are depends on how many matches can be watched. Then it is the first one. */
export const loadWalk = async (n: number): Promise<Walk> => {
  if (!n) return get<Walk>("/api/walk/0");
  const first = await get<Walk>("/api/walk/0");
  return n < first.of ? get<Walk>(`/api/walk/${n}`) : first;
};
/** A match that has been played has no screen, only its score, and the published site keeps no file for it. */
export const loadNight = async (id: string): Promise<NightData | null> => {
  if (!FILES) return get<NightData>(`/api/night/${id}`);
  const f = (await loadCalendar()).find((x) => x.id === id);
  if (!f) return null;
  return f.p
    ? get<NightData>(`/api/night/${id}`)
    : {
        ready: [],
        screen: null,
        fixture: {
          id,
          home: f.home,
          away: f.away,
          kickoff_utc: f.kickoff_utc,
          score: f.score ? { home: f.score[0], away: f.score[1] } : null,
        },
      };
};
const drawingOf = (id: string, sample: number) => `/api/night/${id}/${sample}`;
export const loadDrawing = async (
  id: string,
  sample: number,
  season: number | null,
  club: string | null = null,
): Promise<Drawing | null> => {
  // published, a match of an example season is one of its drawings and has no file of its own
  const W = FILES && season != null ? await loadWalk(season) : null,
    d = W?.matches.find((m) => m.id === id)?.d;
  if (W && d != null) {
    const x = await get<Drawing | null>(drawingOf(id, d));
    return x && { ...x, season: { n: W.season, of: W.of } };
  }
  return get<Drawing | null>(
    `${drawingOf(id, sample)}${season == null ? "" : `?season=${season}${club ? `&club=${club}` : ""}`}`,
  );
};
/** How far the server is with it. Asked anew each time. */
export const loadProgress = async (
  id: string,
  sample: number,
  season: number | null,
  /** Start on it behind whatever somebody is waiting for. */ prepare = false,
) =>
  (await (
    await ask(
      `${drawingOf(id, sample)}/progress?${season == null ? "" : `season=${season}`}${prepare ? "&prepare" : ""}`,
    )
  ).json()) as Progress;
export const loadCredits = () => get<Credits>("/api/credits");
export const loadClub = (slug: string) => get<ClubData>(`/api/club/${slug}`);
export type { Awards } from "../../awards.ts";
export type { Rated } from "../../ratings.ts";
/** The man of the match in a season's matches from place a up to place b, at most sixty at once. */
export const loadBest = async (n: number, a: number, b: number) =>
  FILES
    ? (await get<(BestMan | null)[]>(`/api/best/${n}`)).slice(a, Math.min(b, a + 60))
    : get<(BestMan | null)[]>(`/api/best/${n}/${a}/${b}`);
export const loadAwards = () => get<Awards>("/api/awards");
export const loadPhotos = () => get<Photo[]>("/api/photos");

export const club = (slug: string): ClubInfo =>
  info.get(slug) ?? {
    slug,
    name: slug,
    short_name: slug,
    code: slug.slice(0, 3).toUpperCase(),
    competition: "Championship",
    ground: "",
    city: "",
    capacity: 0,
    crest: "",
  };
export const crestUrl = (slug: string) => `/crests/${club(slug).crest}`;
export const inLeague = (s: Season, c: Competition) =>
  s.season.clubs.filter((x) => x.competition === c).sort((a, b) => a.now.position - b.now.position);
