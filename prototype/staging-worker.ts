/** Works out who runs where, away from the thread that answers visitors: beside the server, in a run of stage.ts, and in the reader's browser for a match nobody staged beforehand. */
import { inspect } from "../docs/design/night/laws.ts";
import { play } from "./src/match/play.ts";
import type { Played } from "./src/match/played.ts";

declare const self: Worker;
export type Job = Played & { key: string };
self.onmessage = ({ data: { key, ...match } }: MessageEvent<Job>) => {
  try {
    const M = play(match); // and what a referee would still say about it, if anything
    self.postMessage({ key, patience: M.patience, broken: inspect(M).map((b) => `${Math.ceil(M.minuteAt(b.t))}' ${b.law}, ${b.by.toFixed(2)}, ${M.nameAt(b.who, b.t)}`) });
  } catch (error) { self.postMessage({ key, error: String(error) }); }
};
