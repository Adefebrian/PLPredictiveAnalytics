/** Plays a match: from scratch, or again from what an earlier staging kept. See played.ts. */
import { stageMatch } from "../../../docs/design/night/match.ts";
import type { Patience, Played } from "./played.ts";
export const play = (x: Played, kept?: Patience | null) => stageMatch(x.events, x.eleven, new Map(x.place), kept ?? undefined, x.forms, x.subs, x.works, x.traits, x.takes, x.gifts);
