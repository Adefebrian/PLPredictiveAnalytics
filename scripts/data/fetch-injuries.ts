/**
 * Injury histories, to learn how long men stay out and how often they are hurt again.
 *
 *   bun scripts/data/fetch-injuries.ts      writes data/raw/injuries/
 *
 * Two sources: the injury table of salimt/football-datasets (public repository without a stated licence, so it is used
 * for measuring only and is never passed on), and "European Football Injuries 2020-2025" on Kaggle (CC BY-SA 4.0).
 */
import { join, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
const out = resolve(import.meta.dir, "../../data/raw/injuries"),
  head = { "user-agent": "research-probe" };
await mkdir(join(out, "europe"), { recursive: true });
const get = async (url: string, to: string) => {
  const f = Bun.file(join(out, to));
  if (await f.exists()) return console.log("have", to);
  const r = await fetch(url, { headers: head, signal: AbortSignal.timeout(90_000) });
  if (!r.ok) return console.log("FAILED", r.status, to);
  await Bun.write(f, await r.arrayBuffer());
  console.log("got", to, Math.round(f.size / 1e3), "kB", r.headers.get("content-type"));
};
await Promise.all([
  get(
    "https://raw.githubusercontent.com/salimt/football-datasets/main/datalake/transfermarkt/player_injuries/player_injuries_updated_20260929.csv",
    "player_injuries.csv",
  ),
  get("https://raw.githubusercontent.com/salimt/football-datasets/main/README.md", "SOURCE.md"),
  get(
    "https://www.kaggle.com/api/v1/datasets/download/sananmuzaffarov/european-football-injuries-2020-2025",
    "europe/europe.zip",
  ),
]);
