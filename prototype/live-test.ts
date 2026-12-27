/**
 * A folder with made-up live numbers, only to try the Base / Live switch and the track record before the live job exists.
 *   bun run live:test                                     writes .cache/LIVE-TEST-NOT-A-FORECAST
 *   LIVE=.cache/LIVE-TEST-NOT-A-FORECAST PORT=3421 bun .built/server.js
 * live.json says `test: true`: the pages then say "Test data, not a forecast", and the server shows such a folder only when
 * LIVE points at it by hand. Never put it under data/.
 */
import { mkdir, readdir, rm, symlink } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Award, Bracket, FixtureForecast, Prob, SeasonForecast } from "../contracts/forecast.ts";
import type { ClubEvent, LiveRecord, LiveShifts, LiveState, Shift } from "../contracts/live.ts";
import { base, here } from "./forecast.ts";

const { dir: FORECAST } = await base(),
  OUT = join(here, ".cache/LIVE-TEST-NOT-A-FORECAST");
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
let a = 7;
const r = () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** Moves a chance on the log-odds scale, so it stays a chance. */
const move = (p: number, by: number) => (p <= 0 || p >= 1 ? p : 1 / (1 + ((1 - p) / p) * Math.exp(-by)));
const clear = (x: number, y: number) =>
  Math.abs(x - y) > 0.003 || (Math.min(x, y) > 0 && Math.abs(Math.log(x / y)) > 0.25);
const read = async <T>(f: string) => (await Bun.file(join(FORECAST, f)).json()) as T,
  write = (f: string, v: unknown) => Bun.write(join(OUT, f), JSON.stringify(v));

const season = await read<SeasonForecast>("season.json"),
  fixtures = await read<FixtureForecast[]>("fixtures.json"),
  awards = await read<Award[]>("awards.json"),
  bracket = await read<Bracket>("bracket.json"),
  shifts: LiveShifts = { clubs: {}, fixtures: {}, awards: {}, bracket: {} };
const form = new Map(season.clubs.map((c) => [c.slug, (r() - 0.5) * 0.8]));
for (const c of season.clubs) {
  const by = form.get(c.slug)!,
    row: LiveShifts["clubs"][string] = { points: { base: c.points.mean, live: c.points.mean + by * 5 } };
  c.points.mean = row.points.live;
  for (const [k, q] of Object.entries(c.events) as [ClubEvent, Prob][]) {
    const p = move(q.p, k === "relegation" ? -by : by),
      s: Shift = { base: q.p, live: p, clear: clear(q.p, p) },
      f = q.p ? p / q.p : 1;
    row[k] = s;
    q.p = p;
    q.lo = Math.min(1, q.lo * f);
    q.hi = Math.min(1, q.hi * f);
  }
  shifts.clubs[c.slug] = row;
}
for (const f of fixtures)
  if (f.forecast) {
    const p = f.forecast,
      by = form.get(f.home)! - form.get(f.away)!,
      v = [move(p.home, by), p.draw, move(p.away, -by)],
      n = v[0]! + v[1]! + v[2]!;
    shifts.fixtures[f.id] = Object.fromEntries(
      (["home", "draw", "away"] as const).map((k, i) => {
        const x = v[i]! / n,
          s = { base: p[k], live: x, clear: clear(p[k], x) };
        p[k] = x;
        return [k, s];
      }),
    ) as LiveShifts["fixtures"][string];
  }
for (const w of awards) {
  shifts.awards[w.id] = {};
  for (const c of w.candidates) {
    const p = move(c.p, form.get(c.club) ?? 0);
    shifts.awards[w.id]![`${c.club}|${c.name}`] = { base: c.p, live: p, clear: clear(c.p, p) };
    c.p = p;
  }
  w.candidates.sort((x, y) => y.p - x.p);
}
for (const t of bracket.ties) {
  shifts.bracket[t.id] = {};
  for (const q of t.sides.flat()) {
    const s = (p: number): Shift => {
      const x = move(p, form.get(q.club)!);
      return { base: p, live: x, clear: clear(p, x) };
    };
    const v = { reach: s(q.reach), win: s(q.win) };
    const o = shifts.bracket[t.id]![q.club],
      sum = (x: Shift | undefined, y: Shift): Shift => {
        const base = (x?.base ?? 0) + y.base,
          live = (x?.live ?? 0) + y.live;
        return { base, live, clear: clear(base, live) };
      };
    shifts.bracket[t.id]![q.club] = { reach: sum(o?.reach, v.reach), win: sum(o?.win, v.win) };
    q.reach = v.reach.live;
    q.win = v.win.live;
  }
}

const last = fixtures
  .filter((f) => f.status === "played" && f.score)
  .sort((x, y) => y.kickoff_utc.localeCompare(x.kickoff_utc))
  .slice(0, 24);
const odds = () => {
  const v = [0.2 + r(), 0.2 + r() * 0.3, 0.2 + r()],
    n = v[0]! + v[1]! + v[2]!;
  return { home: v[0]! / n, draw: v[1]! / n, away: v[2]! / n, exact: 0.02 + r() * 0.1 };
};
const record: LiveRecord[] = last.map((f) => {
  const base = odds(),
    by = (r() - 0.5) * 0.5,
    h = move(base.home, by),
    w = move(base.away, -by),
    n = h + w + base.draw;
  return {
    fixture_id: f.id,
    competition: f.competition,
    matchweek: f.matchweek,
    kickoff_utc: f.kickoff_utc,
    home: f.home,
    away: f.away,
    logged_at: new Date(Date.parse(f.kickoff_utc) - 6 * 3600e3).toISOString(),
    hash: "test",
    base,
    live: { home: h / n, draw: base.draw / n, away: w / n, exact: base.exact * (0.9 + r() * 0.2) },
    weight: 0.2,
    result: f.score!,
  };
});
const gain = record.map((x) => {
    const k = x.result.home > x.result.away ? "home" : x.result.home === x.result.away ? "draw" : "away";
    return Math.log(x.live[k] / x.base[k]);
  }),
  mean = gain.reduce((x, y) => x + y, 0) / gain.length,
  half = (1.96 * Math.sqrt(gain.reduce((x, y) => x + (y - mean) ** 2, 0) / (gain.length - 1))) / Math.sqrt(gain.length);
const state: LiveState = {
  base: { id: basename(FORECAST), hash: "test" },
  generated_at: new Date().toISOString(),
  learned_at: last[0]!.kickoff_utc,
  learned_from: last.length,
  weight: 0.2,
  proof: {
    better: mean - half > 0,
    matches: last.length,
    gain: { mean, lo: mean - half, hi: mean + half },
    method: "Test: the numbers are drawn at random.",
  },
  shifts,
  held_back: [{ fixture_id: last[3]!.id, reason: "test: the shots of one side were missing" }],
  test: true,
};
await write("season.json", season);
await write("fixtures.json", fixtures);
await write("awards.json", awards);
await write("bracket.json", bracket);
await write("live.json", state);
await write("record.json", record);
for (const f of await readdir(FORECAST))
  if (!(await Bun.file(join(OUT, f)).exists())) await symlink(join(FORECAST, f), join(OUT, f)).catch(() => {});
await Bun.write(
  join(OUT, "README.txt"),
  "Made-up numbers to test the pages. Not a forecast. Written by prototype/live-test.ts.\n",
);
console.log(`${OUT}\nLIVE=${OUT} PORT=3421 bun .built/server.js`);
