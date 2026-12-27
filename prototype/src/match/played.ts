/**
 * The one way into the staging. The worker plays a match from scratch and keeps how it did that; the page and the check play
 * it again from what was kept. All of them come through here, so none can leave an input out and show another match than the
 * one that was checked. A new input is made in seated() (match-data.ts), named in Played and playedOf(), and handed over in
 * play() (play.ts, on its own so that the server does not carry the staging code).
 */
import type { Shape } from "../../../docs/design/night/forms.ts";
import type { Traits } from "../../../docs/design/night/brain.ts";
import type { Ev, Man, stageMatch, Sub, Work } from "../../../docs/design/night/match.ts";
import type { Gift, Take } from "../../../docs/design/night/takeon.ts";

/** All a staging depends on, as it is sent to the worker. The store files each answer under the content of this. */
export type Played = {
  events: Ev[];
  /** Who starts, goalkeeper first. */ eleven: [Man[], Man[]];
  /** The position of every man who may take part. */ place: [string, string][];
  /** The formations of both sides, minute by minute. */ forms: [Shape[], Shape[]];
  /** Who comes on for whom, and when. */ subs: Sub[];
  /** The tackles and interceptions, played out on the pitch. */ works: Work[];
  /** How each man of this match differs from others in his place. */ traits: Traits;
  /** Who tries to go past a man, how often, and how often it comes off. */ takes: Take[];
  /** What each man is like on the ball and in goal (data/styles.json). */ gifts: Record<string, Gift>;
};
export type Patience = ReturnType<typeof stageMatch>["patience"];
type Men = { player: string; position?: string | null }[];
export const playedOf = (
  {
    tl,
    eleven,
    forms,
    subs,
    works,
    traits,
    takes,
    gifts,
  }: Omit<Played, "events" | "place"> & { tl: { events: unknown[] } },
  home: Men,
  away: Men,
): Played => ({
  events: tl.events as Ev[],
  eleven,
  place: [...home, ...away].map((p) => [p.player, p.position ?? "Midfielder"]),
  forms,
  subs,
  works,
  traits,
  takes,
  gifts,
});
