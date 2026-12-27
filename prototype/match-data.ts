/**
 * Everything the match screen reads about one fixture, in the shape docs/design/night expects.
 * The night modules take plain data, so the join of forecast, kits, bodies, photos and maps happens here, on the server.
 */
import { small } from "./src/lib/sections.ts";
import { same } from "../scripts/data/lib/people.ts";
import type { ClubInfo } from "./src/lib/data.ts";
import type {
  Availability,
  FixtureForecast,
  Heatmap,
  MatchReport,
  MatchTimeline,
  Photo,
  SeasonForecast,
  Spell,
  Squad,
} from "../contracts/forecast.ts";
import { pickKits, type KitBook } from "./src/match/kits.ts";
import type { Patience, Played } from "./src/match/played.ts";
import type { Ev } from "../docs/design/night/match.ts";
import { aimsOf, linesOf, type Own, type Placement } from "../docs/design/night/aim.ts";
import { outlook, type Outlook } from "../docs/design/night/forms.ts";
import { squadOf } from "../docs/design/night/squad.ts";
import type { Traits } from "../docs/design/night/brain.ts";
import { ready, subsOf, worksOf, type TakeOns } from "../docs/design/night/ready.ts";
import type { Gift } from "../docs/design/night/takeon.ts";
import { takesOf } from "./takes.ts";

export type Sources = {
  season: SeasonForecast;
  clubs: ClubInfo[];
  squads: Squad[];
  heatmaps: Heatmap[];
  photos: Photo[];
  kits: KitBook;
  looks: Record<string, unknown>;
  physique: { club: string; player: string; number: number | null; height_cm: number | null; foot: string | null }[];
  fixtures: FixtureForecast[];
  /** Where recorded shots went, and from where each player takes his. They stay on the server; the page gets the two sides of one match. */ placement: Placement | null;
  shotsOf: Own | null;
  /** Who is injured, banned or expected to leave. */ availability: Availability[];
  /** How the model turns what a player does into a rating; null while a model has none. */ scale: unknown;
  /** What every man is expected to do past a man with the ball (data/takeons.json). */ takeons: TakeOns;
  maps: {
    places: unknown;
    finish: unknown;
    players: {
      club: string;
      player: string;
      place: string;
      role: string;
      shots: number;
      years: string | null;
      shot: number[][] | null;
    }[];
  };
};
const SIDES = ["home", "away"] as const;
/** The chance of every formation at kick-off, after an hour and at the end, over twenty thousand courses of one match. */
const outlooks = new WeakMap<MatchReport, Record<(typeof SIDES)[number], Outlook>>(); // kept with the report it came from, so a new export of the forecast never meets an old answer
const outlookOf = (f: FixtureForecast, r: MatchReport) => {
  const fc = f.forecast!,
    had = outlooks.get(r);
  if (had) return had;
  const B = r.goal_bands,
    out = {
      home: outlook(fc.formations.home, B.home, B.away, fc.stats.home.red_card),
      away: outlook(fc.formations.away, B.away, B.home, fc.stats.away.red_card, 20000, 11),
    };
  outlooks.set(r, out);
  return out;
};

/** Where in the goal each player's shots go, and forty shots that stand for his forecast. The same match always gets the same forty. */
const aims = new WeakMap<MatchReport, { P: Placement; O: Own; aim: Aims }>();
type Aims = {
  basis: Placement["basis"];
  w: number;
  h: number;
  players: Record<(typeof SIDES)[number], ReturnType<typeof aimsOf>>;
  lines: Record<(typeof SIDES)[number], ReturnType<typeof linesOf>>;
};
const aimOf = (f: FixtureForecast, r: MatchReport, P: Placement, O: Own): Aims => {
  const had = aims.get(r);
  if (had?.P === P && had.O === O) return had.aim;
  const seed = Number(f.id),
    players = { home: aimsOf(P, f.home, r.home.players), away: aimsOf(P, f.away, r.away.players) };
  const out: Aims = {
    basis: P.basis,
    w: P.grid.w,
    h: P.grid.h,
    players,
    lines: {
      home: linesOf(P, O, f.home, r.home.players, players.home, seed),
      away: linesOf(P, O, f.away, r.away.players, players.away, seed + 1),
    },
  };
  aims.set(r, { P, O, aim: out });
  return out;
};
/** Least, usual and most any side of this league is expected to have in one match still to come: the edges of the radar. */
const FACTS = ["shots", "shots_on_target", "corners", "possession", "offsides", "fouls", "saves"] as const,
  leagues = new WeakMap<FixtureForecast[], Map<string, Record<string, unknown>>>();
const leagueOf = (name: string, fixtures: FixtureForecast[]) => {
  const known = leagues.get(fixtures) ?? new Map<string, Record<string, unknown>>(),
    had = known.get(name);
  leagues.set(fixtures, known);
  if (had) return had;
  const said = fixtures.flatMap((x) =>
      x.competition === name && x.forecast
        ? SIDES.map((k) => ({
            stats: x.forecast!.stats[k] as Record<string, { mean?: number } | undefined>,
            xg: x.forecast!.expected_goals[k],
          }))
        : [],
    ),
    edge = (all: (number | undefined)[]) => {
      const v = all.filter((q) => q !== undefined);
      return v.length
        ? { low: Math.min(...v), mid: v.reduce((a, b) => a + b, 0) / v.length, high: Math.max(...v) }
        : null;
    };
  const out = {
    name,
    sides: said.length,
    ...Object.fromEntries(FACTS.map((k) => [k, edge(said.map((s) => s.stats[k]?.mean))])),
    xg: edge(said.map((s) => s.xg)),
  };
  known.set(name, out);
  return out;
};

/** Every player of a match as the page and the live figures want him. */
export const playersOf = (r: MatchReport) =>
  Object.fromEntries(
    SIDES.map((s) => [
      s,
      r[s].players.map((p) => ({
        player: p.player,
        position: p.position ?? "Midfielder",
        score: p.score,
        assist: p.assist,
        best: p.best_player,
        rating: p.rating,
        starts: p.starts,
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
        plays: p.plays,
        second: p.second_yellow,
        straight: p.straight_red,
        ways: p.scores_by,
        takes: p.takes,
        setAssist: p.assist_from_set_piece,
      })),
    ]),
  );

export function matchScreen(f: FixtureForecast, r: MatchReport, S: Sources) {
  const fc = f.forecast!,
    slugs = [f.home, f.away],
    of = (slug: string) => S.clubs.find((c) => c.slug === slug)!;
  const club = (slug: string) => {
    const c = of(slug);
    return { slug, name: c.name, short: c.short_name, code: c.code, crest: `/crests/${c.crest}` };
  };
  const photos: Record<string, { src: string; by: string; url: string }> = {};
  for (const s of SIDES) {
    const mine = S.photos.filter((p) => p.club === f[s] && p.file);
    for (const { player } of r[s].players) {
      const hit = same(player, mine, (p) => p.player);
      if (hit)
        photos[player] = {
          src: `/photos/small/${small(hit.file!)}`,
          by: `${hit.author}, ${hit.license}`,
          url: hit.source_url!,
        };
    }
  }
  const map = (slug: string, action: "touch" | "shot") => {
    const h = S.heatmaps.find((x) => x.subject.kind === "club" && x.subject.id === slug && x.action === action)!;
    return { cells: h.cells, basis: h.basis };
  };
  return {
    id: f.id,
    ...pickKits(S.kits, f.home, f.away, (s) => of(s).name),
    maps: {
      clubs: Object.fromEntries(slugs.map((s) => [s, { touch: map(s, "touch"), shot: map(s, "shot") }])),
      places: S.maps.places,
      finish: S.maps.finish,
      players: Object.fromEntries(
        S.maps.players
          .filter((p) => slugs.includes(p.club))
          .map((p) => [p.player, { place: p.place, role: p.role, shots: p.shots, years: p.years, shot: p.shot }]),
      ),
    },
    grid: fc.grid,
    clean: r.clean_sheet,
    first: r.first_goal,
    both: r.both_score,
    totals: r.total_goals_at_least,
    bands: r.goal_bands,
    htft: r.half_time_full_time,
    likeliest: fc.likeliest,
    formations: fc.formations,
    shapes: outlookOf(f, r),
    leverage: (fc.leverage ?? []).map((l) => ({ ...l, name: of(l.club)?.short_name })),
    missing: { home: r.home.missing, away: r.away.missing },
    honest: honest(S.season),
    credits:
      "Line-ups and kit colours: Wikipedia contributors, CC BY-SA 4.0. Results, matches and player percentiles: Matchday Nightly, CC BY 4.0. Match events, take-ons and saves: StatsBomb Open Data; Wyscout (Pappalardo and others), CC BY 4.0. Shots: Understat, ODbL. Tracked positions: SkillCorner Open Data, MIT; Bassek and others 2025, CC BY 4.0. Figures: Microsoft Rocketbox, MIT. Recorded movement: Carnegie Mellon University motion capture database.",
    simulations: S.season.simulations,
    through: S.season.data_through,
    ground: f.ground,
    kickoff: f.kickoff_utc,
    week: f.matchweek,
    chance: { home: fc.home, draw: fc.draw, away: fc.away },
    stats: fc.stats,
    xg: fc.expected_goals,
    home: club(f.home),
    away: club(f.away),
    scale: S.scale,
    league: leagueOf(f.competition, S.fixtures),
    dead: { home: r.home.dead_balls, away: r.away.dead_balls },
    squad: {
      home: squadOf(S.availability, S.fixtures, S.clubs, f.home, f.id),
      away: squadOf(S.availability, S.fixtures, S.clubs, f.away, f.id),
    },
    aim: S.placement && S.shotsOf ? aimOf(f, r, S.placement, S.shotsOf) : null,
    players: playersOf(r),
    takeons: S.takeons.matches[f.id] ?? null,
    photos,
    bodies: Object.fromEntries(
      slugs.flatMap((s) =>
        S.physique
          .filter((p) => p.club === s)
          .map((p) => [
            p.player,
            { number: p.number, height_cm: p.height_cm, foot: p.foot, measured: S.looks[`${s}/${p.player}`] },
          ]),
      ),
    ),
  };
}
export type Lineups = Record<(typeof SIDES)[number], Spell[]>;
/**
 * Who plays in this drawing. The model says so for the matches it has stored; for one drawn here it is the most-used
 * eleven, changed only so far that everyone the drawing names is on the pitch at his minute. The other changes are drawn
 * from the report's chances of coming on and of being taken off, five at most and in three stops, as the laws allow.
 */
export function lineupsOf(
  tl: MatchTimeline,
  f: FixtureForecast,
  r: MatchReport,
  squads: Squad[],
  seed: number,
): Lineups {
  if (tl.lineups) return tl.lineups;
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(v: T[], w: (x: T) => number): T | undefined => {
    let u = rand() * v.reduce((a, x) => a + w(x), 0);
    return v.find((x) => w(x) > 0 && (u -= w(x)) <= 0);
  };
  return Object.fromEntries(
    SIDES.map((side) => {
      const men = new Map(r[side].players.map((p) => [p.player, p])),
        role = (n: string) => men.get(n)?.position ?? "Midfielder",
        starts = (n: string) => men.get(n)?.starts ?? 0,
        keeps = (n: string) => role(n) === "Goalkeeper",
        at = new Map<string, number[]>();
      for (const e of tl.events) {
        const card = e.type === "yellow" || e.type === "red",
          mine = e.side === side;
        for (const n of [mine ? e.player : null, mine ? e.assist : null, card !== mine ? e.victim : null])
          if (n) at.set(n, [...(at.get(n) ?? []), e.t]);
      }
      const xi = squads.find((q) => q.club === f[side])!.eleven.map((p) => p.player),
        later: string[] = [];
      const goals = new Set(
        tl.events.flatMap((e) => (e.type === "goal" && e.side === side ? [e.player, e.assist] : [])),
      ); // whoever scores or sets up a goal comes first
      for (const [n, t] of [...at].sort(
        (a, b) => Number(goals.has(b[0])) - Number(goals.has(a[0])) || a[1][0]! - b[1][0]!,
      )) {
        if (xi.includes(n)) continue;
        const free = xi
            .filter((x) => !(goals.has(n) ? goals : at).has(x) && keeps(x) === keeps(n))
            .sort((a, b) => starts(a) - starts(b)),
          out = free.find((x) => role(x) === role(n)) ?? (t[0]! < 46 ? free[0] : undefined);
        if (t[0]! < 46 && out) xi[xi.indexOf(out)] = n;
        else later.push(n);
      }
      const list: Spell[] = xi.map((n) => ({
        player: n,
        position: role(n),
        on: 0,
        off: tl.events.find((e) => e.type === "red" && e.side === side && e.player === n)?.t ?? 90,
      }));
      for (const n of later.slice(0, 5)) {
        const on = Math.max(46, Math.round(at.get(n)![0]! - 7)),
          out = list
            .filter(
              (p) =>
                p.on === 0 &&
                p.off === 90 &&
                !keeps(p.player) &&
                !(goals.has(n) && !goals.has(p.player) ? [] : (at.get(p.player) ?? [])).some((x) => x > on),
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
      const came = () => list.filter((p) => p.on > 0),
        usual = Math.min(
          5,
          r[side].players.reduce((a, p) => a + (p.comes_on ?? 0), 0),
        );
      let changes = 0;
      for (let k = 0; k < 5; k++) if (rand() < usual / 5) changes++;
      for (let k = 0; k < 24 && came().length < changes; k++) {
        const off = pick(
            list.filter((p) => p.on === 0 && p.off === 90),
            (p) => men.get(p.player)?.taken_off ?? 0,
          ),
          q = off && men.get(off.player)?.off_minute;
        if (!off || !q) break;
        const at5 = [
            [0.05, q.p05],
            [0.25, q.p25],
            [0.5, q.p50],
            [0.75, q.p75],
            [0.95, q.p95],
          ] as const,
          u = 0.05 + rand() * 0.9,
          i = Math.max(
            1,
            at5.findIndex((x) => u <= x[0]),
          ),
          [a, x] = at5[i - 1]!,
          [b, y] = at5[i]!,
          stops = [...new Set(came().map((p) => p.on))];
        let t = +Math.min(89, x + ((u - a) / (b - a)) * (y - x)).toFixed(3);
        if (stops.length >= 3) t = stops.sort((m, n) => Math.abs(m - t) - Math.abs(n - t))[0]!;
        if ((at.get(off.player) ?? []).some((e) => e > t - 1)) continue; // he still has something to do
        const on = pick(
          r[side].players.filter(
            (p) =>
              !at.has(p.player) && !list.some((l) => l.player === p.player) && keeps(p.player) === keeps(off.player),
          ),
          (p) => (p.comes_on ?? 0) * (role(p.player) === off.position ? 1 : 0.15),
        );
        if (!on) continue;
        off.off = t;
        list.push({ player: on.player, position: role(on.player), on: t, off: 90 });
      }
      // tackles won and balls cut out, each man at his own rate for the minutes he plays
      const drawn = (mean: number) => {
        let n = 0;
        for (let left = Math.exp(-mean), p = rand(); p > left; p *= rand()) n++;
        return n;
      };
      for (const p of list) {
        const q = men.get(p.player),
          share = (p.off - p.on) / Math.max(10, q?.minutes?.mean ?? 90);
        if (q?.tackles_won) p.tackles_won = drawn(q.tackles_won.mean * share);
        if (q?.interceptions) p.interceptions = drawn(q.interceptions.mean * share);
      }
      return [side, list];
    }),
  ) as Lineups;
}
/** A shot, a corner or an offside of a man who is not on the pitch at that minute goes to one of his position who is. */
export function onThePitch(events: Ev[], L: Lineups): Ev[] {
  return events.map((e, k) => {
    if (e.type === "yellow" || e.type === "red" || e.type === "var" || e.type === "goal") return e;
    const men = L[e.side],
      on = men.filter((p) => e.t >= p.on && e.t <= p.off);
    if (on.some((p) => p.player === e.player)) return e;
    const was = men.find((p) => p.player === e.player)?.position,
      field = on.filter((p) => (p.position === "Goalkeeper") === (e.type === "save")),
      same = field.filter((p) => p.position === was),
      from = same.length ? same : field;
    return from.length ? { ...e, player: from[(k * 7 + Math.floor(e.t)) % from.length]!.player } : e;
  });
}
/** Who has which place on the pitch, and which formation each side plays from which minute. */
export function seated(
  seed: number,
  tl: { events: Ev[]; lineups: Lineups; subs?: MatchTimeline["subs"] },
  f: FixtureForecast,
  r: MatchReport,
  bodies: Sources["physique"],
  maps: Sources["maps"],
  /** How a man differs from others in his place, by name (data/traits.json). */ traits: Traits,
  /** Take-ons, what each man is like, and whether this is the drawing the file of take-ons was made for. */ going: {
    takeons: TakeOns;
    gifts: Record<string, Gift>;
    first: boolean;
  },
) {
  const about = (n: string) => {
    const p = r.home.players.find((x) => x.player === n) ?? r.away.players.find((x) => x.player === n),
      b = bodies.find((x) => x.player === n && (x.club === f.home || x.club === f.away));
    return {
      height: b?.height_cm,
      foot: b?.foot,
      score: p?.score,
      assist: p?.assist,
      place: maps.players.find((x) => x.player === n && (x.club === f.home || x.club === f.away))?.place,
    };
  };
  const works = worksOf(tl.lineups, seed),
    his = <T>(all: Record<string, T>): Record<string, T> =>
      Object.fromEntries(
        [...tl.lineups.home, ...tl.lineups.away].flatMap(({ player }) => (all[player] ? [[player, all[player]!]] : [])),
      );
  return {
    ...ready({ events: tl.events, lineups: tl.lineups, formations: f.forecast!.formations, about, seed }),
    subs: subsOf(tl.lineups, tl.events, tl.subs),
    works,
    traits: his(traits),
    gifts: his(going.gifts),
    takes: takesOf({ file: going.takeons, id: f.id, first: going.first, seed, lineups: tl.lineups, report: r, works }),
  };
}
/** One drawing of the match: its events, how many of them had their kind filled in from real shots, and the staging. */
/**
 * How this version did on matches it had never seen, in the forecast's own words. What it says about itself comes first,
 * then what was tested: version 3 rests on the test of version 2, and that sentence alone would speak of the wrong one.
 */
export function honest(season: { model: string; limits: string[] }) {
  const n = /v(\d+(?:\.\d+)*)/.exec(season.model)?.[1],
    own = season.limits.filter(
      (l) => n && new RegExp(`\\bversion ${n.replaceAll(".", "\\.")}(?![.\\d]*\\d)`, "i").test(l),
    ),
    tested = season.limits.filter((l) => /^Version \S+ (was|has been) tested/i.test(l));
  return (
    [...new Set([...own, ...tested])].join(" ") || "This forecast does not say how it did on matches it had never seen."
  );
}
export type Drawing = Omit<Played, "events" | "place"> & {
  tl: MatchTimeline & { lineups: Lineups };
  drawn: number;
  patience: Patience | null;
  /** How many drawings the model itself has stored. */ given: number;
  sample: number;
  /** Set when the match belongs to a season somebody is walking through. */ season: { n: number; of: number } | null;
};
export type Screen = ReturnType<typeof matchScreen> & Drawing;

/** Where both leagues stand on the same day: for every Premier League matchweek its usual date and the Championship matchweek that is over by then. */
export type Week = { week: number; date: string; championship: number };
export function calendar(fixtures: FixtureForecast[]): Week[] {
  const days = (league: string) => {
    const by = new Map<number, string[]>();
    for (const f of fixtures)
      if (f.competition === league) by.set(f.matchweek, [...(by.get(f.matchweek) ?? []), f.kickoff_utc]);
    return [...by]
      .sort((a, b) => a[0] - b[0])
      .map(([week, v]) => ({
        week,
        /* the middle one, so a match put off for months does not move its week */ date: v.sort()[
          Math.floor(v.length / 2)
        ]!,
      }));
  };
  const second = days("Championship");
  return days("Premier League").map((w) => ({
    ...w,
    championship: Math.max(0, ...second.filter((x) => x.date.slice(0, 10) <= w.date.slice(0, 10)).map((x) => x.week)),
  }));
}
