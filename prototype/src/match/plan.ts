/**
 * Works out who runs where in this browser, for a match nobody has staged beforehand. That is half a minute to two minutes of
 * arithmetic, so it runs in a worker (staging-worker.ts, the very one the server uses) and never holds up the page.
 * What came out is kept for this visit. `stop` ends the worker at once; the match screen calls it when the reader leaves.
 */
import { FILES } from "../lib/where.ts";
import type { Patience, Played } from "./played.ts";

declare const __PLANNER__: string;
const kept = new Map<string, Patience>(),
  name = (key: string) => `plan ${FILES} ${key}`,
  TOOK = "plan seconds";
let took = 0;
/** How long the last one took here, in seconds; 0 before the first. Better than any figure from another machine. */
export const lastTook = () => {
  try {
    return took || Number(sessionStorage.getItem(TOOK)) || 0;
  } catch {
    return took;
  }
};
export function planOf(key: string): Patience | null {
  const had = kept.get(key);
  if (had) return had;
  if (!FILES) return null; // with a server the code can change under an open page, so nothing is kept beyond it
  try {
    const v = sessionStorage.getItem(name(key));
    return v ? (JSON.parse(v) as Patience) : null;
  } catch {
    return null;
  }
}
export function plan(key: string, job: Played): { done: Promise<Patience>; stop: () => void } {
  const t0 = Date.now(),
    worker = new Worker(__PLANNER__, { type: "module" }),
    stop = () => worker.terminate();
  const done = new Promise<Patience>((ok, no) => {
    worker.onmessage = ({ data }: MessageEvent<{ patience?: Patience; error?: string }>) => {
      stop();
      if (!data.patience) {
        no(new Error(data.error ?? "no plan"));
        return;
      }
      took = Math.round((Date.now() - t0) / 1000);
      try {
        sessionStorage.setItem(TOOK, String(took));
      } catch {
        /* it is in memory */
      }
      kept.set(key, data.patience);
      if (FILES)
        try {
          sessionStorage.setItem(name(key), JSON.stringify(data.patience));
        } catch {
          /* the store of this tab is full: it stays in memory */
        }
      ok(data.patience);
    };
    worker.onerror = (e) => {
      stop();
      no(new Error(e.message || "the worker did not start"));
    };
  });
  worker.postMessage({ key, ...job });
  return { done, stop };
}
