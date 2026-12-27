/**
 * Staging a match takes several seconds the first time: whoever arrives late at the ball is given more time, a referee
 * looks at every foul and offside, and the match is walked again. The answer is small, so it is worked out here once per match,
 * kept on disk, and sent along. The server has two workers: one for what a visitor waits for, one for what is prepared in
 * advance. `bun run stage` (stage.ts) fills the same store beforehand with more of them.
 *
 * The store is .cache/staged/<version>/<match>.json. The version is the content of match.ts and of everything it brings in,
 * so an answer worked out by older code is never read again.
 */
import { basename, dirname, join } from "node:path";
import { mkdir, rename } from "node:fs/promises";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { Patience, Played } from "./src/match/played.ts";
import type { Job } from "./staging-worker.ts";

export type { Patience };
/** What is kept of a staged match: how it was done, and the laws it still breaks, which should be none. */
export type Kept = { patience: Patience; broken: string[] };
type Waiting = {
  job: Job;
  /** When a worker took it, 0 while it stands in line. */ since: number;
  done: (p: Kept | null) => void;
};
/** The built server uses the worker built beside it; the source tree is only read when the server runs from source. The export runs from source too, but has to find what the built worker staged, so it names that one. */
const WORKER =
    process.env.STAGING_WORKER ??
    join(import.meta.dir, import.meta.path.endsWith(".js") ? "staging-worker.js" : "staging-worker.ts"),
  BUILT = WORKER.endsWith(".js"),
  NIGHT = join(import.meta.dir, "../docs/design/night");
/** Everything the staging is made of: match.ts and whatever it brings in, code and tables. A change in any of them makes the kept answers worthless. */
const parts = () => {
  if (BUILT) return [WORKER];
  const seen = new Set<string>(),
    read = new Bun.Transpiler({ loader: "ts" }),
    add = (f: string) => {
      if (seen.has(f) || !existsSync(f)) return;
      seen.add(f);
      if (f.endsWith(".ts"))
        for (const i of read.scanImports(readFileSync(f, "utf8")))
          if (i.path.startsWith(".")) add(join(dirname(f), i.path));
    };
  add(join(NIGHT, "match.ts"));
  return [...seen];
};
let told = "",
  stamp = "",
  checked = 0;
export const version = () => {
  if (told && Date.now() - checked < 1000) return told;
  checked = Date.now();
  const files = parts(),
    now = files.map((f) => statSync(f).mtimeMs).join("-");
  if (now === stamp) return told;
  stamp = now;
  return (told = Bun.hash(
    files
      .map(
        (f) =>
          basename(f) +
          readFileSync(f, "utf8").replace(
            /^\/\/ .*$/gm,
            "",
          ) /* Bun writes the place of each source file there; where it was built does not matter */,
      )
      .join("\n"),
  ).toString(36));
};

/** The charge while the machine runs on its battery (macOS), else null. */
export const battery = async () => {
  const t = await Bun.$`pmset -g batt`
      .quiet()
      .nothrow()
      .text()
      .catch(() => ""),
    m = /(\d+)%; discharging/.exec(t);
  return m ? Number(m[1]) : null;
};
/** A run of stage.ts leaves its process number here, so the server does not work on the same matches at the same time. */
export const RUN = (cache: string) => join(cache, "staged", "running");
/** While this file is there nothing is staged ahead, by the server or by stage.ts. Matches people open are staged as always. */
export const held = (cache: string) => existsSync(join(cache, "staged", "hold"));
export const running = (cache: string) => {
  try {
    process.kill(Number(readFileSync(RUN(cache), "utf8")), 0);
    return true;
  } catch {
    return false;
  }
};

/** Workers with one queue, first come first served. */
function pool(size: number) {
  const queue: Waiting[] = [],
    hands: { worker: Worker | null; made: string; busy: Waiting | null }[] = Array.from({ length: size }, () => ({
      worker: null,
      made: "",
      busy: null,
    }));
  const next = () => {
    for (const h of hands) {
      if (h.busy || !queue.length) continue;
      const w = (h.busy = queue.shift()!),
        end = (p: Kept | null) => {
          h.busy = null;
          w.done(p);
          next();
        };
      if (h.worker && h.made !== version()) {
        h.worker.terminate();
        h.worker = null;
      }
      if (!h.worker) {
        h.made = version();
        h.worker = new Worker(Bun.pathToFileURL(WORKER).href);
        (h.worker as unknown as { unref: () => void }).unref();
      }
      h.worker.onmessage = ({
        data: d,
      }: MessageEvent<{ key: string; patience?: Patience; broken?: string[]; error?: string }>) => {
        if (d.error) console.warn("staging:", d.error);
        end(d.patience ? { patience: d.patience, broken: d.broken ?? [] } : null);
      };
      h.worker.onerror = (e) => {
        console.warn("staging:", e.message);
        h.worker?.terminate();
        h.worker = null;
        end(null);
      };
      w.since = Date.now();
      h.worker.postMessage(w.job);
    }
  };
  return {
    queue,
    add: (w: Waiting) => {
      queue.push(w);
      next();
    },
    busy: () => hands.flatMap((h) => (h.busy ? [h.busy] : [])),
  };
}
/** What a visitor who waits is told: how long it has been worked on, how many stand before it, and how long the last ones took here. */
export type Progress = {
  state: "kept" | "working" | "waiting" | "unknown";
  ahead: number;
  seconds: number;
  usual: number | null;
};
export function createStaging(cache: string, workers = 1) {
  const dir = () => join(cache, "staged", version()),
    known = new Map<string, Promise<Kept | null>>(),
    kept = new Set<string>(),
    urgent = pool(1),
    later = pool(workers),
    took: number[] = [];
  const keyOf = (job: Played) => Bun.hash(version() + JSON.stringify(job)).toString(36),
    pathOf = (key: string) => join(dir(), `${key}.json`);
  /** Null when it could not be worked out; the page then does it itself. */
  const stage = (job: Played, ahead = false): Promise<Kept | null> => {
    const key = keyOf(job),
      hit = known.get(key);
    if (hit) {
      if (!ahead) {
        const i = later.queue.findIndex((w) => w.job.key === key);
        if (i >= 0) urgent.add(later.queue.splice(i, 1)[0]!);
      }
      return hit;
    }
    const path = pathOf(key),
      p = (async () => {
        const file = Bun.file(path);
        if (await file.exists())
          try {
            const v = (await file.json()) as Kept;
            kept.add(key);
            return v;
          } catch {
            /* not readable: work it out again */
          }
        const w: Waiting = { job: { key, ...job }, since: 0, done: () => {} },
          out = await new Promise<Kept | null>((done) => {
            w.done = done;
            (ahead ? later : urgent).add(w);
          });
        if (!out) {
          known.delete(key);
          return null;
        }
        took.push((Date.now() - w.since) / 1000);
        if (took.length > 15) took.shift();
        kept.add(key);
        // written beside its place and moved in, so a server and a run of stage.ts never read each other's half
        await mkdir(dirname(path), { recursive: true });
        await Bun.write(`${path}.${process.pid}`, JSON.stringify(out));
        await rename(`${path}.${process.pid}`, path);
        return out;
      })();
    known.set(key, p);
    if (known.size > 400) {
      const old = known.keys().next().value!;
      known.delete(old);
      kept.delete(old);
    }
    return p;
  };
  const progress = (job: Played): Progress => {
    const key = keyOf(job),
      usual = took.length ? [...took].sort((a, b) => a - b)[took.length >> 1]! : null,
      say = (state: Progress["state"], ahead = 0, seconds = 0): Progress => ({ state, ahead, seconds, usual });
    if (kept.has(key) || existsSync(pathOf(key))) return say("kept");
    const w = [...urgent.busy(), ...later.busy()].find((x) => x.job.key === key);
    if (w) return say("working", 0, (Date.now() - w.since) / 1000);
    const i = urgent.queue.findIndex((x) => x.job.key === key);
    return i >= 0 ? say("waiting", i + 1) : say(known.has(key) ? "waiting" : "unknown");
  };
  /** What is there already, without working anything out. */
  const stored = async (job: Played): Promise<Kept | null> => {
    const file = Bun.file(pathOf(keyOf(job)));
    return (await file.exists()) ? ((await file.json().catch(() => null)) as Kept | null) : null;
  };
  return { stage, progress, stored };
}
