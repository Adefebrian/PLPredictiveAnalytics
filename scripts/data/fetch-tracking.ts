/**
 * Real movement of real matches, to learn how each position moves and handles the ball.
 * - SkillCorner Open Data, MIT: 10 matches of the Australian A-League 2024/25, 10 frames a second, positions named.
 * - SkillCorner Open Data body pose, MIT: 29 joints per player, 25 frames a second, one match.
 * - Bassek et al. 2025, CC BY 4.0: Bundesliga tracking, 25 frames a second, two matches.
 * Files already here with the right size are kept.
 */
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { rename } from "node:fs/promises";
import { join } from "node:path";
const out = join(import.meta.dir, "../../data/raw/tracking"),
  head = { "user-agent": "research-probe" };
const get = async (url: string, to: string, size?: number): Promise<void> => {
  const path = join(out, to),
    f = Bun.file(path);
  if ((await f.exists()) && (!size || f.size === size)) return console.log("have", to);
  for (let go = 0; go < 4; go++) {
    // Written to a side file and continued from where it stopped, so a dropped line costs nothing.
    const part = Bun.file(`${path}.part`),
      had = (await part.exists()) ? part.size : 0;
    let quiet: Timer | undefined;
    const stop = new AbortController(),
      wake = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => stop.abort(), 30_000);
      };
    try {
      wake();
      const r = await fetch(url, {
        headers: { ...head, ...(had ? { range: `bytes=${had}-` } : {}) },
        redirect: "follow",
        signal: stop.signal,
      });
      if (!r.ok) {
        clearTimeout(quiet);
        return console.log("FAILED", r.status, to);
      }
      const sink = createWriteStream(`${path}.part`, { flags: r.status === 206 ? "a" : "w" });
      let n = r.status === 206 ? had : 0,
        told = n;
      for await (const c of r.body!) {
        wake();
        n += c.length;
        if (!sink.write(c)) await once(sink, "drain");
        if (n - told > 5e7) {
          told = n;
          console.log("  ", to, Math.round(n / 1e6), "MB");
        }
      }
      sink.end();
      await once(sink, "finish");
      clearTimeout(quiet);
      await rename(`${path}.part`, path);
      return console.log("got", to, Math.round(n / 1e6), "MB");
    } catch (e) {
      clearTimeout(quiet);
      console.log("retry", to, String(e).slice(0, 80));
    }
  }
};
const raw = "https://raw.githubusercontent.com/SkillCorner/opendata/master/",
  lfs = "https://media.githubusercontent.com/media/SkillCorner/opendata/master/";
await get(`${raw}LICENSE`, "skillcorner/LICENSE");
await get(`${raw}data/matches.json`, "skillcorner/matches.json");
await get(`${raw}data/bodypose/sample_1925299_phase406.jsonl.gz`, "skillcorner/pose-sample.jsonl.gz");
const ids = ["1925299", "1996435", "1886347", "1899585", "1927964", "1953632"];
const small = ids.flatMap((id) =>
  (["match.json", "phases_of_play.csv", "dynamic_events.csv"] as const).map(
    (n) => () => get(`${raw}data/matches/${id}/${id}_${n}`, `skillcorner/${id}_${n}`),
  ),
);
const large = [
  () =>
    get(
      "https://huggingface.co/datasets/SkillCorner/opendata-bodypose/resolve/main/raw/1925299.jsonl.zip",
      "skillcorner/1925299_pose.jsonl.zip",
      623408231,
    ),
  ...ids.map(
    (id) => () =>
      get(
        `${lfs}data/matches/${id}/${id}_tracking_extrapolated.jsonl`,
        `skillcorner/${id}_tracking_extrapolated.jsonl`,
      ),
  ),
  () => get("https://ndownloader.figshare.com/files/51643472", "dfl/J03WN1_info.xml"),
  () => get("https://ndownloader.figshare.com/files/51643496", "dfl/J03WN1_events.xml"),
  () => get("https://ndownloader.figshare.com/files/51643517", "dfl/J03WN1_positions.xml"),
];
for (const g of small) await g();
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let g = large.shift(); g; g = large.shift()) await g();
  }),
);
console.log("done");
