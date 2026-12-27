/**
 * How each man differs from others who play where he plays, in the forecast's own numbers: how often he shoots, is caught
 * offside, crosses, sets others up, is fouled, tackles and intercepts for every ninety minutes of the published matches, and,
 * where Understat has him, how much he shared in the build-up of attacks in earlier seasons. The film turns this into who runs
 * in behind, who stays wide, who is looked for, who carries the ball and who steps in.
 *
 * Every number is the logarithm of his rate over the usual rate of his place, pulled towards zero when little is known of him
 * (six matches' worth of the usual man). 0.69 is twice the usual, -0.69 half. Writes data/traits.json: bun scripts/data/traits.ts
 */
import { join } from "node:path";
const root = join(import.meta.dir, "../.."),
  FC = join(root, "data/forecast/published"),
  json = async (p: string) => (await Bun.file(p).json()) as any;
const [timelines, players, maps] = await Promise.all([
  json(join(FC, "timelines.json")),
  json(join(FC, "players.json")),
  json(join(root, "data/player-maps.json")),
]);
const places = new Map<string, string>((maps.players as any[]).map((p) => [p.player, p.place])),
  WHAT = ["shots", "offsides", "crosses", "key", "fouled", "tackles", "cuts", "xa", "build"] as const;
type What = (typeof WHAT)[number];
type Row = { min: number; position: string; n: Record<What, number>; past: number };
const men = new Map<string, Row>(),
  of = (n: string, position = "Midfielder") => {
    let r = men.get(n);
    if (!r)
      men.set(
        n,
        (r = { min: 0, position, n: Object.fromEntries(WHAT.map((w) => [w, 0])) as Record<What, number>, past: 0 }),
      );
    return r;
  };
for (const t of timelines) {
  for (const s of ["home", "away"] as const)
    for (const p of t.lineups[s]) {
      const r = of(p.player, p.position);
      r.min += (p.off ?? 90) - (p.on ?? 0);
      r.n.crosses += p.crosses ?? 0;
      r.n.fouled += p.fouled ?? 0;
      r.n.tackles += p.tackles_won ?? 0;
      r.n.cuts += p.interceptions ?? 0;
    }
  for (const e of t.events) {
    if (!men.has(e.player)) continue;
    if ((e.type === "shot" || e.type === "goal") && e.origin !== "penalty") of(e.player).n.shots++;
    if (e.type === "offside") of(e.player).n.offsides++;
    if (e.assist && men.has(e.assist)) of(e.assist).n.key++;
  }
}
const xa = new Map<string, [number, number]>(players.map((p: any) => [p.player, [p.xa ?? 0, p.minutes ?? 0]]));
/** Earlier seasons, by name: attacks he had a part in before the shot and the pass to it. */
const past = new Map<string, [number, number]>();
{
  const [head, ...rows] = (
      await Bun.file(join(root, "data/raw/understat-rosters/understat_roster_1524.csv")).text()
    ).split("\n"),
    c = head!.split(","),
    n = c.indexOf("player"),
    t = c.indexOf("time"),
    b = c.indexOf("xGBuildup");
  for (const l of rows) {
    const r = l.split(",");
    if (r.length < c.length) continue;
    const o = past.get(r[n]!) ?? [0, 0];
    o[0] += Number(r[b]) || 0;
    o[1] += Number(r[t]) || 0;
    past.set(r[n]!, o);
  }
}
const placeOf = (n: string, r: Row) => places.get(n) ?? r.position,
  groups = new Map<string, { min: number; n: Record<What, number>; xaMin: number; pastMin: number }>();
for (const [n, r] of men) {
  const g = placeOf(n, r),
    o = groups.get(g) ?? {
      min: 0,
      n: Object.fromEntries(WHAT.map((w) => [w, 0])) as Record<What, number>,
      xaMin: 0,
      pastMin: 0,
    };
  o.min += r.min;
  for (const w of WHAT) o.n[w] += r.n[w];
  const x = xa.get(n),
    p = past.get(n);
  if (x) {
    o.n.xa += x[0];
    o.xaMin += x[1];
  }
  if (p) {
    o.n.build += p[0];
    o.pastMin += p[1];
  }
  groups.set(g, o);
}
const LIKE = 6 * 90,
  over = (n: number, min: number, usual: number) =>
    usual > 0 ? Math.log((n + usual * LIKE) / (min + LIKE) / usual) : 0,
  cut = (v: number) => Math.round(Math.max(-1.1, Math.min(1.1, v)) * 100) / 100;
/** One man: runs beyond the line, stays wide and crosses, is looked for, carries, tackles, reads the pass. */
const out = Object.fromEntries(
  [...men]
    .filter(([, r]) => r.position !== "Goalkeeper")
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([n, r]) => {
      const g = groups.get(placeOf(n, r))!,
        rate = (w: What) => over(r.n[w], r.min, g.n[w] / Math.max(1, g.min)),
        x = xa.get(n),
        p = past.get(n),
        makes = x ? over(x[0], x[1], g.n.xa / Math.max(1, g.xaMin)) : 0,
        build = p && p[1] > 450 ? over(p[0], p[1], g.n.build / Math.max(1, g.pastMin)) : null;
      return [
        n,
        {
          run: cut(0.6 * rate("shots") + 0.4 * rate("offsides")),
          wide: cut(rate("crosses")),
          hub: cut(build === null ? 0.5 * makes + 0.2 * rate("key") : 0.6 * build + 0.4 * makes),
          carry: cut(rate("fouled")),
          bite: cut(rate("tackles")),
          read: cut(rate("cuts")),
        },
      ];
    }),
);
await Bun.write(
  join(root, "data/traits.json"),
  JSON.stringify({
    basis: `Averages over ${timelines.length} matches of the published forecast (${(await json(join(FC, "season.json"))).model ?? "see manifest"}), against the usual man in the same place; build-up shares from Understat rosters 2015 to 2024 where he is in them.`,
    men: out,
  }).replace(/\},"/g, '},\n"') + "\n",
);
console.log(Object.keys(out).length, "men;", [...groups].map(([g, o]) => `${g} ${Math.round(o.min / 90)}`).join(", "));
for (const n of [
  "Erling Haaland",
  "Phil Foden",
  "Bruno Fernandes",
  "Rodri",
  "Harvey Barnes",
  "Dan Burn",
  "Declan Rice",
  "Virgil van Dijk",
  "Anthony Elanga",
  "Bukayo Saka",
  "Tyler Reinders",
  "Nico González",
])
  if (out[n]) console.log(n.padEnd(17), placeOf(n, men.get(n)!).padEnd(6), JSON.stringify(out[n]));
