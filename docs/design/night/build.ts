/** Builds one self-contained file: docs/design/night/index.html. Run: bun docs/design/night/build.ts */
import { join, resolve } from "node:path";
import { same } from "../../../scripts/data/lib/people.ts";
import { stageMatch } from "./match.ts";
import { fillKinds } from "./kinds.ts";
import { ready, subsOf, takeonsOf, worksOf } from "./ready.ts";
import { outlook } from "./forms.ts";
import { aimed, aimsOf, linesOf, type Own, type Placement } from "./aim.ts";
import { squadOf } from "./squad.ts";
import { META, NOTICE } from "../../../rights/rights.ts";
const here = import.meta.dir,
  root = join(here, "../../.."),
  proto = join(root, "prototype"),
  FC = resolve(root, process.env.FORECAST ?? "data/forecast/published");
const ID = process.argv[2] ?? "2645363";
const json = async (p: string) => (await Bun.file(p).json()) as any;
const b64 = async (p: string) => Buffer.from(await Bun.file(p).arrayBuffer()).toString("base64");
const [fixtures, reports, timelines, squads, season, clubs, photos] = await Promise.all([
  ...["fixtures", "reports", "timelines", "squads", "season"].map((n) => json(join(FC, `${n}.json`))),
  json(join(root, "data/clubs.json")),
  json(join(root, "data/photos.json")),
]);
const f = fixtures.find((x: any) => x.id === ID),
  report = reports.find((x: any) => x.fixture_id === ID),
  tl = timelines.find((x: any) => x.fixture_id === ID);
const pictures: Record<string, unknown> = {};
/** Photos are shown small, so they travel small; the original stays in data/photos. */
const small = async (file: string) => {
  const out = join(
    root,
    "data/photos/small",
    `${file
      .split("/")
      .at(-1)!
      .replace(/\.\w+$/, "")}.jpg`,
  );
  if (!(await Bun.file(out).exists())) {
    await Bun.$`mkdir -p ${join(root, "data/photos/small")}`;
    const r = await Bun.$`sips -s format jpeg -s formatOptions 78 -Z 360 ${join(root, file)} --out ${out}`
      .quiet()
      .nothrow();
    if (r.exitCode) return join(root, file);
  }
  return out;
};
for (const side of ["home", "away"])
  for (const name of report[side].players.map((p: any) => p.player) as string[]) {
    const hit = same(
      name,
      photos.filter((p: any) => p.club === f[side] && p.file),
      (p: any) => p.player,
    ) as any;
    if (hit)
      pictures[name] = {
        src: `data:image/jpeg;base64,${await b64(await small(hit.file))}`,
        by: `${hit.author}, ${hit.license}`,
        url: hit.source_url,
      };
  }
const looks = (await json(join(root, "data/looks.json"))) as Record<string, unknown>;
const physique = (await json(join(root, "data/physique.json"))) as any[],
  bodies = Object.fromEntries(
    ["home", "away"].flatMap((s) =>
      physique
        .filter((p) => p.club === f[s])
        .map((p) => [
          p.player,
          { number: p.number, height_cm: p.height_cm, foot: p.foot, measured: looks[`${f[s]}/${p.player}`] },
        ]),
    ),
  );
const figure = join(root, "assets/footballer"),
  figurePics: Record<string, string> = {};
for await (const n of new Bun.Glob("*.{webp,png}").scan(figure))
  figurePics[n.replace(/\.\w+$/, "")] = await b64(join(figure, n));
/** Home side in its first shirt; the visitors change when the shirts would look alike, as the referee would ask. */
const heatmaps = await json(join(FC, "heatmaps.json"));
const kitsOf = async (h: string, a: string) => {
  const file = Bun.file(join(root, "data/kits.json"));
  if (!(await file.exists())) return null;
  const K = (await file.json()) as any;
  if (!K[h] || !K[a]) return null;
  const c = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)),
    gap = (x: string, y: string) => Math.hypot(...c(x).map((v, i) => v - c(y)[i]!)),
    far = (k: any) =>
      gap(K[h].home.shirt, k.shirt) +
      (k.pattern === "stripes" || K[h].home.pattern === "stripes"
        ? Math.min(0, gap(K[h].home.second, k.shirt) - 160) * 0.5
        : 0);
  const options = [K[a].home, K[a].away, K[a].third].filter(Boolean);
  return [
    K[h].home,
    options.find((k: any) => far(k) > 150) ?? options.toSorted((x: any, y: any) => far(y) - far(x))[0],
  ];
};
const club = async (slug: string) => {
  const c = clubs.find((x: any) => x.slug === slug);
  return {
    slug,
    name: c.name,
    short: c.short_name,
    code: c.code,
    crest: `data:image/svg+xml;base64,${await b64(join(root, "data/crests", c.crest))}`,
  };
};
/** Least, usual and most any side of this league is expected to have in one match still to come: the edges of the radar. */
const leagueOf = (comp: string) => {
  const said = fixtures.filter((x: any) => x.competition === comp && x.forecast),
    all = (g: (s: any, x: any, k: "home" | "away") => number | undefined) => {
      const v = said
        .flatMap((x: any) => (["home", "away"] as const).map((k) => g(x.forecast.stats[k], x, k)))
        .filter((q: any) => q !== undefined)
        .sort((a: number, b: number) => a - b) as number[];
      return v.length ? { low: v[0]!, mid: v.reduce((a, b) => a + b, 0) / v.length, high: v.at(-1)! } : null;
    };
  return {
    name: comp,
    sides: said.length * 2,
    ...Object.fromEntries(
      ["shots", "shots_on_target", "corners", "possession", "offsides", "fouls", "saves"].map((k) => [
        k,
        all((s) => s[k]?.mean),
      ]),
    ),
    xg: all((_, x, k) => x.forecast.expected_goals[k]),
  };
};
const keep = (p: any) => ({
  player: p.player,
  position: p.position,
  score: p.score,
  assist: p.assist,
  best: p.best_player,
  rating: p.rating,
  starts: p.starts,
  plays: p.plays,
  on: p.comes_on,
  off: p.taken_off,
  offAt: p.off_minute,
  card: p.yellow_card,
  red: p.red_card,
  minutes: p.minutes,
  shots: p.shots,
  fouls: p.fouls,
  tackles: p.tackles_won,
  cuts: p.interceptions,
  target: p.shots_on_target?.mean,
  saves: p.saves,
  second: p.second_yellow,
  straight: p.straight_red,
  ways: p.scores_by,
  takes: p.takes,
  setAssist: p.assist_from_set_piece,
});
const maps = await json(join(root, "data/player-maps.json"));
/**
 * Who plays in this draw. The engine says so when it can; until then it is the most-used eleven, changed only so far that
 * everyone the draw names is on the pitch at his minute.
 */
const lineup = (side: "home" | "away") => {
  if (tl.lineups?.[side]) return tl.lineups[side];
  const other = side === "home" ? "away" : "home",
    men = report[side].players as any[],
    role = (n: string) => men.find((p) => p.player === n)?.position ?? "Midfielder",
    starts = (n: string) => men.find((p) => p.player === n)?.starts ?? 0,
    at = new Map<string, number[]>();
  for (const e of tl.events) {
    const card = e.type === "yellow" || e.type === "red";
    for (const n of [
      e.side === side ? e.player : null,
      e.side === side ? e.assist : null,
      (card ? e.side === other : e.side === side) ? e.victim : null,
    ])
      if (n) at.set(n, [...(at.get(n) ?? []), e.t]);
  }
  const eleven = squads.find((q: any) => q.club === f[side]).eleven.map((p: any) => p.player) as string[],
    xi = [...eleven],
    later: string[] = [];
  for (const [n, t] of [...at].sort((a, b) => a[1][0]! - b[1][0]!)) {
    if (xi.includes(n)) continue;
    const free = xi.filter((x) => !at.has(x) && (role(x) === "Goalkeeper") === (role(n) === "Goalkeeper")),
      out =
        free.filter((x) => role(x) === role(n)).sort((a, b) => starts(a) - starts(b))[0] ??
        (t[0]! < 46 ? free.sort((a, b) => starts(a) - starts(b))[0] : undefined);
    if (t[0]! < 46 && out) xi[xi.indexOf(out)] = n;
    else later.push(n);
  }
  const list = xi.map((n) => ({
    player: n,
    position: role(n),
    on: 0,
    off: tl.events.find((e: any) => e.type === "red" && e.side === side && e.player === n)?.t ?? 90,
  }));
  for (const n of later.slice(0, 5)) {
    const t = at.get(n)![0]!,
      on = Math.max(46, Math.round(t - 7)),
      out = list
        .filter(
          (p) =>
            p.on === 0 && p.off === 90 && p.position !== "Goalkeeper" && !(at.get(p.player) ?? []).some((x) => x > on),
        )
        .sort(
          (a, b) =>
            Number(b.position === role(n)) - Number(a.position === role(n)) || starts(a.player) - starts(b.player),
        )[0];
    if (out) {
      out.off = on;
      list.push({ player: n, position: role(n), on, off: 90 });
    }
  }
  return list;
};
const lineups = { home: lineup("home"), away: lineup("away") },
  scaleFile = Bun.file(join(FC, "rating-scale.json")),
  scale = (await scaleFile.exists()) ? await scaleFile.json() : null;
const data = {
  kits: await kitsOf(f.home, f.away),
  maps: {
    clubs: Object.fromEntries(
      [f.home, f.away].map((s: string) => [
        s,
        Object.fromEntries(
          (["touch", "shot"] as const).map((a) => {
            const h = heatmaps.find((x: any) => x.subject.kind === "club" && x.subject.id === s && x.action === a);
            return [a, { cells: h.cells, basis: h.basis }];
          }),
        ),
      ]),
    ),
    places: maps.places,
    finish: maps.finish,
    players: Object.fromEntries(
      maps.players
        .filter((p: any) => p.club === f.home || p.club === f.away)
        .map((p: any) => [p.player, { place: p.place, role: p.role, shots: p.shots, years: p.years, shot: p.shot }]),
    ),
  },
  grid: f.forecast.grid,
  clean: report.clean_sheet,
  first: report.first_goal,
  both: report.both_score,
  totals: report.total_goals_at_least,
  bands: report.goal_bands,
  htft: report.half_time_full_time,
  likeliest: f.forecast.likeliest,
  formations: f.forecast.formations,
  leverage: (f.forecast.leverage ?? []).map((l: any) => ({
    ...l,
    name: clubs.find((c: any) => c.slug === l.club)?.short_name,
  })),
  missing: { home: report.home.missing, away: report.away.missing },
  honest:
    "On 2,744 matches it had never seen, in Spain, Germany, Italy and France, this model beat a standard one. The English test season had been used before, so for England that is not proven. Bookmakers' closing odds were still better.",
  credits:
    "Line-ups and kit colours: Wikipedia contributors, CC BY-SA 4.0. Results, matches and player percentiles: Matchday Nightly, CC BY 4.0. Match events, take-ons and saves: StatsBomb Open Data; Wyscout (Pappalardo and others), CC BY 4.0. Shots: Understat, ODbL. Tracked positions: SkillCorner Open Data, MIT; Bassek and others 2025, CC BY 4.0. Figures: Microsoft Rocketbox, MIT. Recorded movement: Carnegie Mellon University motion capture database.",
  simulations: season.simulations,
  through: season.data_through,
  ground: f.ground,
  kickoff: f.kickoff_utc,
  week: f.matchweek,
  chance: { home: f.forecast.home, draw: f.forecast.draw, away: f.forecast.away },
  stats: f.forecast.stats,
  xg: f.forecast.expected_goals,
  home: await club(f.home),
  away: await club(f.away),
  tl,
  scale,
  eleven: [lineups.home, lineups.away].map((l: any[]) =>
    l.filter((p) => p.on === 0).map((p) => ({ player: p.player, position: p.position })),
  ),
  players: { home: report.home.players.map(keep), away: report.away.players.map(keep) },
  photos: pictures,
  bodies,
  dead: { home: report.home.dead_balls, away: report.away.dead_balls },
  squad: await (async () => {
    const A = await json(join(FC, "availability.json"));
    return { home: squadOf(A, fixtures, clubs, f.home, ID), away: squadOf(A, fixtures, clubs, f.away, ID) };
  })(),
};
/* EVENTS names another list of events, to try out moments a match may not contain */ const kinds = fillKinds(
  process.env.EVENTS ? await json(process.env.EVENTS) : tl.events,
  await json(join(root, "data/chance-kinds.json")),
  Number(ID),
);
const P = (await json(join(root, "data/placement.json"))) as Placement;
kinds.events = aimed(kinds.events, P, Number(ID));
(data as any).aim = {
  basis: P.basis,
  w: P.grid.w,
  h: P.grid.h,
  players: { home: aimsOf(P, f.home, report.home.players), away: aimsOf(P, f.away, report.away.players) },
};
{
  const O = (await json(join(root, "data/processed/own-shots.json"))) as Own,
    A = (data as any).aim;
  A.lines = {
    home: linesOf(P, O, f.home, report.home.players, A.players.home, Number(ID)),
    away: linesOf(P, O, f.away, report.away.players, A.players.away, Number(ID) + 1),
  };
}
(data as any).league = leagueOf(f.competition);
data.tl = { ...tl, lineups, events: kinds.events };
(data as any).drawn = kinds.drawn;
/* who plays where: the drawn eleven, in the shape the forecast gives them, and how that shape changes with the score */
{
  const men = [...data.players.home, ...data.players.away] as any[],
    about = (n: string) => {
      const p = men.find((x) => x.player === n),
        b = bodies[n] as any;
      return {
        height: b?.height_cm,
        foot: b?.foot,
        score: p?.score,
        assist: p?.assist,
        place: (data as any).maps.players[n]?.place,
      };
    };
  const set = ready({ events: kinds.events, lineups, formations: f.forecast.formations, about, seed: Number(ID) });
  (data as any).eleven = set.eleven;
  (data as any).forms = set.forms;
  const subs = subsOf(lineups, kinds.events, tl.subs);
  (data as any).subs = subs;
  const works = worksOf(lineups, Number(ID));
  (data as any).works = works;
  {
    /* how each of them differs from others in his place */ const T = (await json(join(root, "data/traits.json"))).men;
    (data as any).traits = Object.fromEntries(
      [...lineups.home, ...lineups.away].filter((p: any) => T[p.player]).map((p: any) => [p.player, T[p.player]]),
    );
  }
  {
    /* who takes men on in this match, and what each man is like at it */ const file = await json(
        join(root, "data/takeons.json"),
      ),
      men = (await json(join(root, "data/styles.json"))).men,
      m = file.matches[ID];
    (data as any).takeons = m ? { home: m.home, away: m.away } : null;
    (data as any).takes = takeonsOf(file, ID);
    (data as any).gifts = Object.fromEntries(
      [...lineups.home, ...lineups.away].filter((p: any) => men[p.player]).map((p: any) => [p.player, men[p.player]]),
    );
  }
  /* the chance of every shape, over twenty thousand courses of this match */ const B = (data as any).bands,
    red = (s: "home" | "away") => f.forecast.stats[s].red_card ?? 0.05;
  (data as any).shapes = {
    home: outlook(f.forecast.formations.home, B.home, B.away, red("home")),
    away: outlook(f.forecast.formations.away, B.away, B.home, red("away"), 20000, 11),
  };
  (data as any).patience = stageMatch(
    kinds.events,
    set.eleven as any,
    new Map(men.map((p: any) => [p.player, p.position])),
    undefined,
    set.forms,
    subs,
    works,
    (data as any).traits,
    (data as any).takes,
    (data as any).gifts,
  ).patience;
}
const fonts = join(here, "fonts");
const face = async (file: string, weight: number, range: string) =>
  `@font-face{font-family:"Chakra Petch";font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${await b64(join(fonts, file))}) format("woff2");unicode-range:${range}}`;
const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+2000-206F,U+20AC",
  EXT = "U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF";
const faces = (
  await Promise.all(
    [500, 600, 700].flatMap((w) => [
      face(`chakra-petch-latin-${w}-normal.woff2`, w, LATIN),
      face(`chakra-petch-latin-ext-${w}-normal.woff2`, w, EXT),
    ]),
  )
).join("\n");
const res = await Bun.build({
  entrypoints: [join(here, "frame.ts")],
  target: "browser",
  format: "esm",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "from-prototype",
      setup(b) {
        b.onResolve({ filter: /^three$/ }, () => ({ path: Bun.resolveSync("three/webgpu", proto) }));
        b.onResolve({ filter: /^three\// }, (a) => ({ path: Bun.resolveSync(a.path, proto) }));
      },
    },
  ],
});
if (!res.success) {
  for (const l of res.logs) console.error(l);
  process.exit(1);
}
const js = `/*! ${NOTICE} */\n` + (await res.outputs[0]!.text()).replaceAll("</script", "<\\/script");
const safe = (v: unknown) => JSON.stringify(v).replaceAll("<", "\\u003c");
const parts: Record<string, string> = {
  faces,
  rights: META,
  css:
    (await Bun.file(join(here, "frame.css")).text()) +
    (await Bun.file(join(here, "ink.css")).text()) +
    (await Bun.file(join(here, "analysis.css")).text()),
  data: safe(data),
  footballer: await b64(join(figure, "footballer.bin")),
  figurePics: safe(figurePics),
  figureSkin: await Bun.file(join(figure, "skin.json")).text(),
  crowd: await b64(join(figure, "crowd/crowd.bin")),
  crowdLooks: await b64(join(figure, "crowd/crowd.webp")),
  turf: await b64(join(here, "../../../assets/pitch/turf.webp")),
  turfNormal: await b64(join(here, "../../../assets/pitch/turf-normal.webp")),
  js,
};
const html = (await Bun.file(join(here, "frame.html")).text()).replace(/\/\*\{(\w+)\}\*\//g, (_, k) => parts[k]!);
await Bun.write(resolve(here, process.env.OUT ?? "index.html"), html);
console.log(
  `index.html ${(html.length / 1e6).toFixed(2)} MB, photos for ${Object.keys(pictures).length} of ${report.home.players.length + report.away.players.length} players`,
);
