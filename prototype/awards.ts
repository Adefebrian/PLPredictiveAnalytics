/** The season awards: the engine's awards.json when it is there. Until then the two that the player forecast already holds, and nothing invented for the rest. */
import type { Award, PlayerForecast } from "../contracts/forecast.ts";
import type { Rated } from "./ratings.ts";

export type Awards = {
  awards: Award[];
  /** False while four of the six are still to come. */ complete: boolean;
  /** Predicted rating of every player, by "club|name". */ ratings?: Record<string, Rated>;
};
export function awardsFrom(file: Award[] | null, players: PlayerForecast[], simulations: number): Awards {
  if (file?.length) return { awards: file, complete: file.length >= 6 };
  const pl = players.filter((p) => p.competition === "Premier League"),
    basis = `Share of ${simulations.toLocaleString("en-GB")} simulated seasons he ends on top of, a shared first place counted for each.`;
  const list = (
    id: Award["id"],
    rule: string,
    measure: string,
    of: (p: PlayerForecast) => { p: number; now?: number; final?: Award["candidates"][number]["final"] } | null,
  ): Award => ({
    id,
    competition: "premier-league",
    kind: "counted",
    rule,
    basis,
    past_seasons: 0,
    candidates: pl
      .flatMap((x) => {
        const v = of(x);
        return v ? [{ name: x.player, club: x.club, measure, ...v }] : [];
      })
      .sort((a, b) => b.p - a.p),
  });
  return {
    complete: false,
    awards: [
      list("golden-boot", "The most goals in the league.", "goals", (x) => ({
        p: x.top_scorer.p || x.top_scorer.hi,
        now: x.goals,
        final: x.final_goals,
      })),
      list("playmaker", "The most assists in the league.", "assists", (x) =>
        x.top_assist
          ? {
              p: x.top_assist.p || x.top_assist.hi,
              ...(x.assists == null ? {} : { now: x.assists }),
              ...(x.final_assists ? { final: x.final_assists } : {}),
            }
          : null,
      ),
    ],
  };
}
