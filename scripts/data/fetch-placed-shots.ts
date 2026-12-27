/**
 * Every recorded shot with the point where it crossed the goal line, or missed, or was blocked.
 * Source: StatsBomb open data (free for research, credit required): recent men's tournaments and leagues with players
 * who may play in England today, plus the matches already on disk. Only the shots are kept.
 *
 *   bun scripts/data/fetch-placed-shots.ts      writes data/raw/statsbomb/placed-shots.json; safe to run again
 */
import { join, resolve } from "node:path";
import { readdirSync } from "node:fs";
const DIR = join(resolve(import.meta.dir, "../.."), "data/raw/statsbomb"),
  OUT = join(DIR, "placed-shots.json"),
  BASE = "https://raw.githubusercontent.com/statsbomb/open-data/master/data/";
const WANT = [
  "55/282",
  "55/43",
  "43/106",
  "43/3",
  "9/281",
  "7/235",
  "7/108",
  "223/282",
  "1267/107",
  "44/107",
  "11/90",
  "11/42",
];
type Shot = {
  m: number;
  c: string;
  p: string;
  x: number;
  y: number;
  ex: number;
  ey: number;
  ez: number | null;
  body: string;
  tech: string;
  kind: string;
  out: string;
  xg: number;
};
const had = (await Bun.file(OUT).exists())
    ? ((await Bun.file(OUT).json()) as { done: number[]; shots: Shot[] })
    : { done: [], shots: [] },
  done = new Set(had.done),
  shots = had.shots;
const get = async (u: string) => {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(u, { headers: { "user-agent": "research-probe" }, signal: AbortSignal.timeout(40000) });
      if (!r.ok) throw new Error(`${r.status} ${u}`);
      return await r.json();
    } catch (e) {
      if (k === 2) throw e;
      await Bun.sleep(900 * (k + 1));
    }
  }
};
const keep = (events: any[], m: number, c: string) => {
  for (const e of events)
    if (e.type?.name === "Shot")
      shots.push({
        m,
        c,
        p: e.player.name,
        x: e.location[0],
        y: e.location[1],
        ex: e.shot.end_location[0],
        ey: e.shot.end_location[1],
        ez: e.shot.end_location[2] ?? null,
        body: e.shot.body_part.name,
        tech: e.shot.technique.name,
        kind: e.shot.type.name,
        out: e.shot.outcome.name,
        xg: +(e.shot.statsbomb_xg ?? 0).toFixed(4),
      });
  done.add(m);
};
const save = () => Bun.write(OUT, JSON.stringify({ basis: "StatsBomb open data", done: [...done], shots }));
for (const f of readdirSync(join(DIR, "events"))) {
  const m = parseInt(f);
  if (done.has(m)) continue;
  try {
    keep(
      JSON.parse(new TextDecoder().decode(Bun.gunzipSync(await Bun.file(join(DIR, "events", f)).bytes()))),
      m,
      "2/27",
    );
  } catch (e) {
    console.log("skip", f, String(e).slice(0, 80));
  }
}
await save();
console.log("on disk", done.size, "matches", shots.length, "shots");
const todo: [number, string][] = [];
for (const c of WANT)
  for (const m of (await get(`${BASE}matches/${c}.json`)) as any[])
    if (!done.has(m.match_id)) todo.push([m.match_id, c]);
console.log("to fetch", todo.length);
let failed = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let t = todo.shift(); t; t = todo.shift()) {
      try {
        keep((await get(`${BASE}events/${t[0]}.json`)) as any[], t[0], t[1]);
        if (done.size % 40 === 0) {
          await save();
          console.log(done.size, "matches", shots.length, "shots");
        }
      } catch (e) {
        failed++;
        console.log(String(e).slice(0, 100));
      }
    }
  }),
);
await save();
console.log("done", done.size, "matches", shots.length, "shots,", failed, "failed");
