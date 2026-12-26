/**
 * Live mode: a second forecast that starts from the base and learns from every new match.
 * Design: docs/superpowers/specs/2026-12-26-live-mode-design.md. The base is never touched.
 *
 * Producer: the live job (not built yet). Consumer: prototype/ and, later, the web app.
 *
 * data/forecast/live/latest is one complete forecast folder, switched in one step (a symlink to a dated folder):
 *   everything contracts/forecast.ts names for a model folder, with the live chances
 *   live.json      LiveState       where it comes from, what it learned from, how far it is from the base
 *   record.json    LiveRecord[]    every forecast that was logged before kick-off and has been played since
 *
 * The web shows a Base / Live switch only while the folder is whole, live.json is there and `base.id` is the base the web
 * shows. It takes every live number from this folder and works out none itself. A chance without a shift below (players,
 * exact scores, trios) is shown in Live without a difference.
 */
import type { Competition } from "./forecast.ts";

export type LiveState = {
  /** The base it started from: folder name under data/forecast, and the hash its frozen model was logged with. */
  base: { id: string; hash: string };
  /** When this folder was written, UTC. The web shows its age when a source was down. */
  generated_at: string;
  /** When it last learned from a match, UTC. Null before the first one: live and base are then the same. */
  learned_at: string | null;
  /** Matches learned from since the base was published. */
  learned_from: number;
  /** Weight of live in the blend that is shown, 0 to 1. The rest is the base. 0 means the two are the same. */
  weight: number;
  proof: LiveProof;
  shifts: LiveShifts;
  /** Finished matches that did not pass the checks and were not learned from, with the reason in plain words. */
  held_back: { fixture_id: string; reason: string }[];
  /** Set by tests only. The page then says on every screen that the numbers are test data. */
  test?: true;
};

/** Whether live has been better than the base, on matches both forecast before kick-off. */
export type LiveProof = {
  /** True only when the whole interval below is above 0. The page claims nothing before that. */
  better: boolean;
  /** Matches it is judged on. The same ones as in record.json. */
  matches: number;
  /**
   * How much more chance live gave to what happened, per match, in the mean logarithm of the chance of the 1X2 result:
   * live minus base. Above 0 is better. `lo` and `hi` are the 95% interval. Null while there are no matches.
   */
  gain: { mean: number; lo: number; hi: number } | null;
  /** How the interval was worked out, in plain words, for the reader. */
  method: string;
};

/**
 * One chance in both forecasts, 0 to 1. The difference shown is live minus base.
 * `clear` is false when it is no larger than the noise of the two simulations; the page then says "no clear change".
 */
export type Shift = { base: number; live: number; clear: boolean };

/** The names of a club's chances are those of ClubForecast["events"]. */
export type ClubEvent = "title" | "top4" | "top6" | "automatic_promotion" | "playoffs" | "playoff_winner" | "promotion" | "relegation";

export type LiveShifts = {
  /** By club slug. Every chance the club has in season.json is here too. */
  clubs: Record<string, Partial<Record<ClubEvent, Shift>> & { /** Expected points at the end. */ points: { base: number; live: number } }>;
  /** By fixture id, for every match still to play. */
  fixtures: Record<string, { home: Shift; draw: Shift; away: Shift }>;
  /** By award id, then "club|name" of the candidate. */
  awards: Record<string, Record<string, Shift>>;
  /** By play-off tie id, then club slug: being in the tie on either side, and winning it. */
  bracket: Record<string, Record<string, { reach: Shift; win: Shift }>>;
};

/** One match that both forecast before kick-off and that has been played. Newest first in the file. */
export type LiveRecord = {
  fixture_id: string;
  competition: Competition;
  matchweek: number;
  kickoff_utc: string;
  home: string;
  away: string;
  /** When both forecasts were logged, always before kick-off, and the hash they were logged with. */
  logged_at: string;
  hash: string;
  /** Chances of a home win, a draw and an away win, and the chance of the exact score that came out. */
  base: LiveOdds;
  live: LiveOdds;
  /** Weight of live in the blend at that time. */
  weight: number;
  result: { home: number; away: number };
};
export type LiveOdds = { home: number; draw: number; away: number; exact: number };
