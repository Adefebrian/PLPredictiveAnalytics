/**
 * Baseline forecast (v0): the standard public recipe, kept as the opponent the
 * real engine has to beat. Dixon-Coles goals with time decay, fixed strengths,
 * independent simulated seasons.
 *
 *   bun scripts/baseline/forecast-v0.ts [simulations]
 */
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type {
  Bracket,
  BracketTie,
  ClubForecast,
  Competition,
  FixtureForecast,
  Heatmap,
  MatchEvent,
  MatchTimeline,
  PlayerForecast,
  Prob,
  Range,
  SeasonForecast,
  SideStats,
  Squad,
} from "../../contracts/forecast.ts";
import { club } from "../data/lib/clubs.ts";
import { readCsv, type Row } from "../data/lib/csv.ts";
import { same } from "../data/lib/people.ts";

const ROOT = resolve(import.meta.dir, "../..");
const RAW = join(ROOT, "data/raw");
const OUT = join(ROOT, "data/forecast/v0");
const SIMS = Number(process.argv[2] ?? 100_000);
const HALF_LIFE_DAYS = 300;
const PRIOR_SD = 0.35;
const MAX_GOALS = 10;
const PL: Competition = "Premier League";
const CH: Competition = "Championship";

/* ---------- random numbers: seeded, so every run is repeatable ---------- */
let state = 20261225;
const rand = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const poisson = (l: number) => {
  const limit = Math.exp(-l);
  let k = 0;
  for (let p = rand(); p > limit; p *= rand()) k++;
  return k;
};
const pick = <T>(items: T[], weight: (x: T) => number): T => {
  let r = rand() * items.reduce((n, x) => n + weight(x), 0);
  for (const x of items) if ((r -= weight(x)) <= 0) return x;
  return items.at(-1)!;
};

/* ---------- load ---------- */
type Match = { comp: Competition; date: string; home: string; away: string; hg: number; ag: number };
const registry = (await Bun.file(join(ROOT, "data/clubs.json")).json()) as {
  slug: string;
  name: string;
  competition: Competition;
}[];
const slugOf = new Map(registry.map((c) => [c.name, c.slug]));
const slug = (name: string) => slugOf.get(club(name)) ?? club(name);

const [archive, fixtures, table, squadRows, goalRows, pxRows, fbref, fd, tm, wiki] = await Promise.all([
  readCsv(join(RAW, "nightly/results-archive.csv")),
  readCsv(join(RAW, "nightly/matches.csv")),
  readCsv(join(RAW, "nightly/table.csv")),
  readCsv(join(RAW, "nightly/squads.csv")),
  readCsv(join(RAW, "nightly/goals.csv")),
  readCsv(join(RAW, "nightly/player-match-xg.csv")),
  readCsv(join(RAW, "fbref-2627/players_data_light-2026_2027.csv")),
  Promise.all(
    ["1819", "1920", "2021", "2122", "2223", "2324", "2425", "2526"].map((s) =>
      readCsv(join(RAW, `football-datasets/season-${s}.csv`)),
    ),
  ),
  readCsv(join(RAW, "transfermarkt/games.csv")),
  readCsv(join(RAW, "wikipedia-2627/squads.csv")),
]);

const history: Match[] = [];
const row = (r: Row): Match => ({
  comp: r.competition as Competition,
  date: r.date_uk!,
  home: slug(r.home!),
  away: slug(r.away!),
  hg: Number(r.home_score),
  ag: Number(r.away_score),
});
for (const r of archive) if (Number(r.season) >= 2023) history.push(row(r));
for (const m of (await Bun.file(join(RAW, "openfootball/2023-24.en.2.json")).json()).matches)
  if (m.score?.ft)
    history.push({
      comp: CH,
      date: m.date,
      home: slug(m.team1),
      away: slug(m.team2),
      hg: m.score.ft[0],
      ag: m.score.ft[1],
    });
const played = fixtures.filter((r) => r.status === "played");
for (const r of played) history.push(row(r));
const dataThrough = played
  .map((r) => r.date_uk!)
  .sort()
  .at(-1)!;

/* ---------- fit: weighted Poisson with a normal prior, by gradient steps ---------- */
const teams = [...new Set(history.flatMap((m) => [m.home, m.away]))];
const ix = new Map(teams.map((t, i) => [t, i]));
const n = teams.length;
const theta = new Float64Array(2 * n + 4); // attack, defence, then base and home edge per league
theta[2 * n] = theta[2 * n + 1] = Math.log(1.25);
theta[2 * n + 2] = theta[2 * n + 3] = 0.2;
const end = Date.parse(dataThrough);
const obs = history.map((m) => ({
  h: ix.get(m.home)!,
  a: ix.get(m.away)!,
  l: m.comp === PL ? 0 : 1,
  hg: m.hg,
  ag: m.ag,
  w: 0.5 ** ((end - Date.parse(m.date)) / 864e5 / HALF_LIFE_DAYS),
}));
{
  const m1 = new Float64Array(theta.length);
  const m2 = new Float64Array(theta.length);
  for (let step = 1; step <= 1500; step++) {
    const g = new Float64Array(theta.length);
    for (const o of obs) {
      const lh = Math.exp(theta[2 * n + o.l]! + theta[2 * n + 2 + o.l]! + theta[o.h]! + theta[n + o.a]!);
      const la = Math.exp(theta[2 * n + o.l]! + theta[o.a]! + theta[n + o.h]!);
      const dh = o.w * (o.hg - lh);
      const da = o.w * (o.ag - la);
      g[o.h]! += dh;
      g[n + o.a]! += dh;
      g[o.a]! += da;
      g[n + o.h]! += da;
      g[2 * n + o.l]! += dh + da;
      g[2 * n + 2 + o.l]! += dh;
    }
    for (let i = 0; i < 2 * n; i++) g[i]! -= theta[i]! / PRIOR_SD ** 2;
    for (let i = 0; i < theta.length; i++) {
      m1[i] = 0.9 * m1[i]! + 0.1 * g[i]!;
      m2[i] = 0.999 * m2[i]! + 0.001 * g[i]! ** 2;
      theta[i]! += (0.02 * (m1[i]! / (1 - 0.9 ** step))) / (Math.sqrt(m2[i]! / (1 - 0.999 ** step)) + 1e-9);
    }
  }
}
const lambda = (comp: Competition, home: string, away: string, neutral = false): [number, number] => {
  const l = comp === PL ? 0 : 1;
  const h = ix.get(home)!;
  const a = ix.get(away)!;
  const edge = neutral ? theta[2 * n + 2 + l]! / 2 : theta[2 * n + 2 + l]!;
  const back = neutral ? theta[2 * n + 2 + l]! / 2 : 0;
  return [
    Math.exp(theta[2 * n + l]! + edge + theta[h]! + theta[n + a]!),
    Math.exp(theta[2 * n + l]! + back + theta[a]! + theta[n + h]!),
  ];
};
const tau = (h: number, a: number, lh: number, la: number, rho: number) =>
  h === 0 && a === 0
    ? 1 - lh * la * rho
    : h === 0 && a === 1
      ? 1 + lh * rho
      : h === 1 && a === 0
        ? 1 + la * rho
        : h === 1 && a === 1
          ? 1 - rho
          : 1;
let rho = 0;
{
  let best = -Infinity;
  for (let r = -0.15; r <= 0.1; r += 0.01) {
    let ll = 0;
    for (const [i, o] of obs.entries()) {
      const [lh, la] = lambda(history[i]!.comp, history[i]!.home, history[i]!.away);
      ll += o.w * Math.log(tau(o.hg, o.ag, lh, la, r));
    }
    if (ll > best) [best, rho] = [ll, r];
  }
}
const pmf = (l: number) => {
  const out = [Math.exp(-l)];
  for (let k = 1; k <= MAX_GOALS; k++) out.push((out[k - 1]! * l) / k);
  return out;
};
const scoreGrid = (lh: number, la: number) => {
  const [ph, pa] = [pmf(lh), pmf(la)];
  const g = ph.map((x, h) => pa.map((y, a) => x * y * tau(h, a, lh, la, rho)));
  const total = g.flat().reduce((x, y) => x + y, 0);
  return g.map((r) => r.map((x) => x / total));
};
const outcome = (g: number[][]) => {
  let home = 0,
    draw = 0,
    away = 0;
  g.forEach((r, h) =>
    r.forEach((p, a) => {
      if (h > a) home += p;
      else if (h === a) draw += p;
      else away += p;
    }),
  );
  return { home, draw, away };
};

/* ---------- match statistics learned from past Premier League seasons ---------- */
type Line = { a: number; b: number; sd: number };
const fitLine = (xs: number[], ys: number[], sd?: number): Line => {
  const mx = xs.reduce((p, c) => p + c, 0) / xs.length;
  const my = ys.reduce((p, c) => p + c, 0) / ys.length;
  let sxy = 0,
    sxx = 0;
  xs.forEach((x, i) => {
    sxy += (x - mx) * (ys[i]! - my);
    sxx += (x - mx) ** 2;
  });
  const b = sxy / sxx;
  const a = my - b * mx;
  const res = Math.sqrt(ys.reduce((s, y, i) => s + (y - a - b * xs[i]!) ** 2, 0) / ys.length);
  return { a, b, sd: sd ?? res };
};
const statLines: Record<string, Line> = {};
let redRate = 0;
{
  const xs: number[] = [];
  const ys: Record<string, number[]> = { S: [], ST: [], C: [], F: [], Y: [] };
  let reds = 0,
    sides = 0;
  for (const season of fd) {
    const s = new Map<string, { gf: number; ga: number; p: number }>();
    for (const r of season)
      for (const [t, gf, ga] of [
        [r.HomeTeam!, +r.FTHG!, +r.FTAG!],
        [r.AwayTeam!, +r.FTAG!, +r.FTHG!],
      ] as const) {
        const e = s.get(t) ?? { gf: 0, ga: 0, p: 0 };
        e.gf += gf;
        e.ga += ga;
        e.p++;
        s.set(t, e);
      }
    const mean = [...s.values()].reduce((p, c) => p + c.gf / c.p, 0) / s.size;
    for (const r of season)
      for (const [t, o, k] of [
        [r.HomeTeam!, r.AwayTeam!, "H"],
        [r.AwayTeam!, r.HomeTeam!, "A"],
      ] as const) {
        const [T, O] = [s.get(t)!, s.get(o)!];
        xs.push(((T.gf / T.p) * (O.ga / O.p)) / mean); // expected goals from season form
        for (const key of Object.keys(ys)) ys[key]!.push(Number(r[k + key]));
        reds += Number(r[k + "R"]) > 0 ? 1 : 0;
        sides++;
      }
  }
  for (const [k, v] of Object.entries(ys)) statLines[k] = fitLine(xs, v);
  redRate = reds / sides;
}

/* ---------- Wyscout 2017/18: possession and where each role acts ---------- */
const COLS = 21,
  ROWS = 14;
const heatmaps: Heatmap[] = [];
let possessionLine: Line;
{
  type Ev = {
    eventName: string;
    playerId: number;
    teamId: number;
    matchId: number;
    positions: { x: number; y: number }[];
  };
  const [events, players, matches] = (await Promise.all(
    ["events_England", "players", "matches_England"].map((f) => Bun.file(join(RAW, `wyscout-1718/${f}.json`)).json()),
  )) as [
    Ev[],
    { wyId: number; role: { name: string } }[],
    { wyId: number; teamsData: Record<string, { teamId: number; side: string; score: number }> }[],
  ];
  const role = new Map(players.map((p) => [p.wyId, p.role.name]));
  const grids = new Map<string, number[][]>();
  const passes = new Map<string, number>();
  for (const e of events) {
    if (e.eventName === "Pass") {
      const k = `${e.matchId}|${e.teamId}`;
      passes.set(k, (passes.get(k) ?? 0) + 1);
    }
    const at = e.positions[0];
    const r = role.get(e.playerId);
    if (!at || !r || !["Pass", "Shot", "Others on the ball", "Duel", "Free Kick"].includes(e.eventName)) continue;
    const c = Math.min(COLS - 1, Math.floor((at.x / 100) * COLS));
    const y = Math.min(ROWS - 1, Math.floor((at.y / 100) * ROWS));
    for (const k of e.eventName === "Shot" ? [`${r}|touch`, `${r}|shot`] : [`${r}|touch`]) {
      const g = grids.get(k) ?? Array.from({ length: ROWS }, () => Array<number>(COLS).fill(0));
      g[y]![c]!++;
      grids.set(k, g);
    }
  }
  for (const [k, g] of grids) {
    const [id, action] = k.split("|") as [string, "touch" | "shot"];
    const total = g.flat().reduce((a, b) => a + b, 0);
    heatmaps.push({
      subject: { kind: "role", id },
      action,
      cols: COLS,
      rows: ROWS,
      cells: g.map((r) => r.map((x) => x / total)),
      basis: "Premier League 2017/18 event data (Wyscout), all clubs, by role",
      sample: total,
    });
  }
  const gd = new Map<number, number>();
  for (const m of matches) {
    const [a, b] = Object.values(m.teamsData);
    gd.set(a!.teamId, (gd.get(a!.teamId) ?? 0) + (a!.score - b!.score) / 38);
    gd.set(b!.teamId, (gd.get(b!.teamId) ?? 0) + (b!.score - a!.score) / 38);
  }
  const xs: number[] = [],
    ys: number[] = [];
  for (const m of matches) {
    const t = Object.values(m.teamsData);
    const h = t.find((x) => x.side === "home")!,
      a = t.find((x) => x.side === "away")!;
    const ph = passes.get(`${m.wyId}|${h.teamId}`) ?? 0,
      pa = passes.get(`${m.wyId}|${a.teamId}`) ?? 0;
    xs.push(gd.get(h.teamId)! - gd.get(a.teamId)! + 0.3);
    ys.push((100 * ph) / (ph + pa));
  }
  possessionLine = fitLine(xs, ys);
}
const normalRange = (mean: number, sd: number, lo = 0, hi = Infinity): Range => {
  const c = (z: number) => Math.min(hi, Math.max(lo, mean + z * sd));
  return { mean, p05: c(-1.645), p25: c(-0.674), p50: c(0), p75: c(0.674), p95: c(1.645) };
};
const sideStats = (own: number, opp: number): SideStats => {
  const s = (k: string) => normalRange(statLines[k]!.a + statLines[k]!.b * own, statLines[k]!.sd);
  return {
    possession: normalRange(50 + possessionLine.b * (own - opp), possessionLine.sd, 5, 95),
    shots: s("S"),
    shots_on_target: s("ST"),
    corners: s("C"),
    fouls: s("F"),
    yellow_cards: s("Y"),
    red_card: redRate,
  };
};

/* ---------- formations: what each club used in its last recorded season ---------- */
const formations = new Map<string, { formation: string; p: number }[]>();
{
  const seen = new Map<string, { season: number; count: Map<string, number> }>();
  for (const r of tm) {
    if (r.competition_id !== "GB1") continue;
    for (const [name, f] of [
      [r.home_club_name!, r.home_club_formation!],
      [r.away_club_name!, r.away_club_formation!],
    ] as const) {
      if (!f || Number(r.season) < 2024) continue;
      const k = slug(name);
      const e = seen.get(k);
      const cur =
        !e || Number(r.season) > e.season ? { season: Number(r.season), count: new Map<string, number>() } : e;
      if (Number(r.season) < cur.season) continue;
      const shape = f.match(/^[\d-]+/)![0];
      cur.count.set(shape, (cur.count.get(shape) ?? 0) + 1);
      seen.set(k, cur);
    }
  }
  for (const [k, { count }] of seen) {
    const total = [...count.values()].reduce((a, b) => a + b, 0);
    formations.set(
      k,
      [...count].map(([formation, c]) => ({ formation, p: c / total })).sort((a, b) => b.p - a.p),
    );
  }
}

/* ---------- players: who takes each club's goals and assists ---------- */
type P = {
  player: string;
  club: string;
  comp: Competition;
  position?: string;
  minutes?: number;
  starts: number;
  goals: number;
  assists?: number;
  xg: number;
  xa: number;
  goalShare: number;
  assistShare: number;
  /** Has left the club this season. Coming back is unlikely, not impossible. */
  left?: boolean;
};
const people = new Map<string, P>();
const person = (player: string, clubSlug: string, comp: Competition) => {
  const k = `${clubSlug}|${player}`;
  let p = people.get(k);
  if (!p)
    people.set(
      k,
      (p = { player, club: clubSlug, comp, starts: 0, goals: 0, xg: 0, xa: 0, goalShare: 0, assistShare: 0 }),
    );
  return p;
};
for (const r of squadRows)
  if (r.season === "2026" && registry.some((c) => c.name === r.club)) {
    const p = person(r.player!, slug(r.club!), PL);
    p.position = r.player_position!;
    p.minutes = Number(r.minutes);
    p.starts = Number(r.starts);
  }
for (const r of pxRows) {
  const p = person(r.player!, slug(r.club!), r.competition as Competition);
  p.xg += Number(r.model_xg);
  p.xa += Number(r.model_xa);
}
for (const r of goalRows)
  if (r.season === "2026" && r.goal_kind !== "own goal")
    person(r.scorer!, slug(r.club!), r.competition as Competition).goals++;
{
  // Championship squads, starts included, from the club season articles.
  const known = Map.groupBy([...people.values()], (p) => p.club);
  for (const r of wiki) {
    const comp = registry.find((c) => c.slug === r.club)!.competition;
    const hit = same(r.player!, known.get(r.club!) ?? [], (p) => p.player);
    if (!hit && (comp === PL || (r.left === "true" && !Number(r.appearances)))) continue;
    const p = hit ?? person(r.player!, r.club!, comp);
    p.left = r.left === "true";
    p.position ??= r.position;
    if (comp === CH) p.starts = Number(r.starts);
  }
  const byName = Map.groupBy(
    [...people.values()].filter((p) => p.comp === PL),
    (p) => p.club,
  );
  for (const r of fbref) {
    if (!/Premier League/.test(r.Comp!)) continue;
    const hit = same(r.Player!, byName.get(slug(r.Squad!)) ?? [], (m) => m.player);
    if (hit) hit.assists = (hit.assists ?? 0) + Number(r.Ast);
  }
}
const ASSISTED = 308 / 435; // share of PL goals with an assist this season (FBref)
const OWN_GOALS =
  goalRows.filter((r) => r.season === "2026" && r.goal_kind === "own goal").length /
  goalRows.filter((r) => r.season === "2026").length;
const byClub = Map.groupBy([...people.values()], (p) => p.club);
for (const mates of byClub.values()) {
  // Nobody is written off: a floor keeps every outfield player's chance above zero.
  const here = (p: P) => (p.left ? 0.002 : 1);
  const g = (p: P) => here(p) * ((p.position === "Goalkeeper" ? 0.002 : 0.05) + 0.7 * p.xg + 0.3 * p.goals);
  const a = (p: P) => here(p) * ((p.position === "Goalkeeper" ? 0.01 : 0.05) + 0.6 * p.xa + 0.4 * (p.assists ?? p.xa));
  const [tg, ta] = [mates.reduce((s, p) => s + g(p), 0), mates.reduce((s, p) => s + a(p), 0)];
  for (const p of mates) {
    p.goalShare = g(p) / tg;
    p.assistShare = a(p) / ta;
  }
}

/* ---------- probabilities that never hide a small chance ---------- */
const prob = (hits: number, possible = true): Prob => {
  const p = hits / SIMS;
  if (hits === 0) return { p: 0, lo: 0, hi: possible ? 3 / SIMS : 0, possible };
  if (hits === SIMS) return { p: 1, lo: 1 - 3 / SIMS, hi: 1, possible };
  const z = 1.96,
    d = 1 + (z * z) / SIMS,
    c = p + (z * z) / (2 * SIMS);
  const e = z * Math.sqrt((p * (1 - p)) / SIMS + (z * z) / (4 * SIMS * SIMS));
  return { p, lo: (c - e) / d, hi: (c + e) / d, possible };
};
/** Chance of k or more goals at rate l, accurate however small it is. */
const atLeast = (k: number, l: number): number => {
  if (k <= 0) return 1;
  if (l <= 0) return 0;
  let term = Math.exp(-l);
  for (let i = 1; i <= k; i++) term *= l / i;
  let total = 0;
  for (let i = k; term > total * 1e-12; i++) {
    total += term;
    term *= l / (i + 1);
  }
  return Math.min(1, total);
};
/** Average of exact per-season chances: unlike a count of hits, it is never zero for a possible event. */
const averaged = (sum: number, squares: number): Prob => {
  const p = sum / SIMS;
  const e = 1.96 * Math.sqrt(Math.max(0, squares / SIMS - p * p) / SIMS);
  return { p, lo: Math.max(0, p - e), hi: Math.min(1, p + e), possible: p > 0 };
};
const range = (v: ArrayLike<number>): Range => {
  const s = Float64Array.from(v).sort();
  const q = (x: number) => s[Math.min(s.length - 1, Math.floor(x * s.length))]!;
  return {
    mean: s.reduce((a, b) => a + b, 0) / s.length,
    p05: q(0.05),
    p25: q(0.25),
    p50: q(0.5),
    p75: q(0.75),
    p95: q(0.95),
  };
};

/* ---------- simulate the season ---------- */
const leagues = ([PL, CH] as const).map((comp) => {
  const clubs = registry.filter((c) => c.competition === comp).map((c) => c.slug);
  const at = new Map(clubs.map((c, i) => [c, i]));
  const now = new Map(table.filter((r) => r.competition === comp).map((r) => [slug(r.club!), r]));
  const left = fixtures
    .filter((r) => r.competition === comp && r.status !== "played")
    .map((r) => {
      const [home, away] = [slug(r.home!), slug(r.away!)];
      const [lh, la] = lambda(comp, home, away);
      const cdf = new Float64Array((MAX_GOALS + 1) ** 2);
      let s = 0;
      scoreGrid(lh, la)
        .flat()
        .forEach((p, i) => (cdf[i] = s += p));
      return { h: at.get(home)!, a: at.get(away)!, mw: Number(r.matchweek), cdf };
    })
    .sort((x, y) => x.mw - y.mw);
  return {
    comp,
    clubs,
    now,
    left,
    weeks: [...new Set(left.map((f) => f.mw))],
    positions: clubs.map(() => new Uint32Array(clubs.length)),
    points: clubs.map(() => new Uint8Array(SIMS)),
    goals: clubs.map(() => new Uint8Array(SIMS)),
    paths: [] as Uint8Array[][],
  };
});
for (const l of leagues) l.paths = l.weeks.map(() => l.clubs.map(() => new Uint8Array(SIMS)));

type Leg = { home: string; away: string; score: { home: number; away: number } };
type Tie = {
  id: BracketTie["id"];
  home: string;
  away: string;
  legs: Leg[];
  decided_by: "90 minutes" | "extra time" | "penalties";
  winner: string;
};
const goalsIn = (home: string, away: string, share = 1, neutral = false): Leg => {
  const [h, a] = lambda(CH, home, away, neutral);
  return { home, away, score: { home: poisson(h * share), away: poisson(a * share) } };
};
const settle = (id: Tie["id"], seedHigh: string, seedLow: string): Tie => {
  // Higher seed hosts an eliminator, and hosts the second leg of a semi-final.
  const legs = id.startsWith("semi")
    ? [goalsIn(seedLow, seedHigh), goalsIn(seedHigh, seedLow)]
    : [goalsIn(seedHigh, seedLow, 1, id === "final")];
  let diff = legs.reduce((s, l) => s + (l.home === seedHigh ? 1 : -1) * (l.score.home - l.score.away), 0);
  let decided_by: Tie["decided_by"] = "90 minutes";
  if (diff === 0) {
    const extra = goalsIn(seedHigh, seedLow, 1 / 3, id === "final");
    const last = legs.at(-1)!;
    last.score.home += extra.score.home;
    last.score.away += extra.score.away;
    diff = extra.score.home - extra.score.away;
    decided_by = "extra time";
  }
  if (diff === 0) {
    diff = rand() < 0.5 ? 1 : -1;
    decided_by = "penalties";
  }
  return { id, home: seedHigh, away: seedLow, legs, decided_by, winner: diff > 0 ? seedHigh : seedLow };
};
const TIES: BracketTie["id"][] = ["eliminator-5v8", "eliminator-6v7", "semi-3", "semi-4", "final"];
const reach = new Map<string, number>();
const wins = new Map<string, number>();
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const trios = new Map<string, number>();
const drops = new Map<string, number>();
const brackets = new Map<string, { n: number; ties: Tie[] }>();
const promotedCount = new Map<string, number>();

for (let s = 0; s < SIMS; s++) {
  for (const l of leagues) {
    const N = l.clubs.length;
    const pts = new Int16Array(N),
      gd = new Int16Array(N),
      gf = new Int16Array(N);
    l.clubs.forEach((c, i) => {
      const r = l.now.get(c)!;
      pts[i] = +r.points!;
      gd[i] = +r.goal_difference!;
      gf[i] = +r.goals_for!;
    });
    const start = gf.slice();
    let w = 0;
    for (const [i, f] of l.left.entries()) {
      const u = rand();
      let lo = 0,
        hi = f.cdf.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (f.cdf[m]! < u) lo = m + 1;
        else hi = m;
      }
      const h = Math.floor(lo / (MAX_GOALS + 1)),
        a = lo % (MAX_GOALS + 1);
      gf[f.h]! += h;
      gf[f.a]! += a;
      gd[f.h]! += h - a;
      gd[f.a]! += a - h;
      if (h > a) pts[f.h]! += 3;
      else if (h < a) pts[f.a]! += 3;
      else {
        pts[f.h]!++;
        pts[f.a]!++;
      }
      if (l.left[i + 1]?.mw !== f.mw) {
        for (let t = 0; t < N; t++) l.paths[w]![t]![s] = pts[t]!;
        w++;
      }
    }
    const order = Array.from({ length: N }, (_, i) => i)
      .map((i) => ({ i, tie: rand() }))
      .sort((x, y) => pts[y.i]! - pts[x.i]! || gd[y.i]! - gd[x.i]! || gf[y.i]! - gf[x.i]! || x.tie - y.tie)
      .map((x) => x.i);
    order.forEach((t, pos) => l.positions[t]![pos]!++);
    for (let t = 0; t < N; t++) {
      l.points[t]![s] = pts[t]!;
      l.goals[t]![s] = gf[t]! - start[t]!;
    }
    bump(
      drops,
      `${l.comp}|${order
        .slice(-3)
        .map((i) => l.clubs[i]!)
        .sort()
        .join(",")}`,
    );
    if (l.comp === CH) {
      const seed = order.map((i) => l.clubs[i]!);
      const rank = (c: string) => seed.indexOf(c);
      const e1 = settle("eliminator-5v8", seed[4]!, seed[7]!);
      const e2 = settle("eliminator-6v7", seed[5]!, seed[6]!);
      const [best, worst] = [e1.winner, e2.winner].sort((x, y) => rank(x) - rank(y)) as [string, string];
      const s3 = settle("semi-3", seed[2]!, worst);
      const s4 = settle("semi-4", seed[3]!, best);
      const [f1, f2] = [s3.winner, s4.winner].sort((x, y) => rank(x) - rank(y)) as [string, string];
      const final = settle("final", f1, f2);
      const ties = [e1, e2, s3, s4, final];
      ties.forEach((t) => {
        bump(reach, `${t.id}|0|${t.home}`);
        bump(reach, `${t.id}|1|${t.away}`);
        bump(wins, `${t.id}|${t.winner === t.home ? 0 : 1}|${t.winner}`);
      });
      const up = [seed[0]!, seed[1]!, final.winner];
      up.forEach((c) => bump(promotedCount, c));
      bump(promotedCount, `po|${final.winner}`);
      bump(trios, up.sort().join(","));
      const k = [...seed.slice(2, 8).sort(), "|", final.winner].join(",");
      const b = brackets.get(k);
      if (b) b.n++;
      else brackets.set(k, { n: 1, ties });
    }
  }
}

/* ---------- rare club events: importance sampling ----------
 * Counting cannot see an event of one in ten million. Here one club's matches are
 * steered toward the event, and every season is weighted by how much likelier
 * the steering made it, so the average is still the true chance. */
const RARE_SEASONS = 6_000;
type EventKey = Exclude<keyof ClubForecast["events"], never>;
const rare = (l: (typeof leagues)[number], c: string, steer: number): Map<EventKey, { p: number; se: number }> => {
  const me = l.clubs.indexOf(c);
  const N = l.clubs.length;
  const W = MAX_GOALS + 1;
  let logZ = 0;
  const games = l.left.map((f) => {
    const side = f.h === me ? 1 : f.a === me ? -1 : 0;
    if (!side) return { ...f, side };
    let sum = 0;
    const cdf = f.cdf.map((x, i) => {
      const p = x - (i ? f.cdf[i - 1]! : 0);
      return (sum += p * Math.exp(steer * side * Math.sign(Math.floor(i / W) - (i % W))));
    });
    logZ += Math.log(sum);
    return { ...f, side, cdf: cdf.map((x) => x / sum) };
  });
  const base = l.clubs.map((x) => l.now.get(x)!);
  const totals = new Map<EventKey, [number, number]>();
  for (let s = 0; s < RARE_SEASONS; s++) {
    const pts = base.map((r) => +r.points!),
      gd = base.map((r) => +r.goal_difference!),
      gf = base.map((r) => +r.goals_for!);
    let results = 0;
    for (const f of games) {
      const u = rand();
      let lo = 0,
        hi = f.cdf.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (f.cdf[m]! < u) lo = m + 1;
        else hi = m;
      }
      const h = Math.floor(lo / W),
        a = lo % W;
      results += f.side * Math.sign(h - a);
      gf[f.h]! += h;
      gf[f.a]! += a;
      gd[f.h]! += h - a;
      gd[f.a]! += a - h;
      if (h > a) pts[f.h]! += 3;
      else if (h < a) pts[f.a]! += 3;
      else {
        pts[f.h]!++;
        pts[f.a]!++;
      }
    }
    const w = Math.exp(logZ - steer * results);
    const luck = l.clubs.map(() => rand());
    const order = l.clubs
      .map((_, i) => i)
      .sort((x, y) => pts[y]! - pts[x]! || gd[y]! - gd[x]! || gf[y]! - gf[x]! || luck[x]! - luck[y]!);
    const place = order.indexOf(me) + 1;
    const hit = (k: EventKey, yes: boolean) => {
      const t = totals.get(k) ?? [0, 0];
      if (yes) {
        t[0] += w;
        t[1] += w * w;
      }
      totals.set(k, t);
    };
    hit("title", place === 1);
    hit("relegation", place > N - 3);
    if (l.comp === PL) {
      hit("top4", place <= 4);
      hit("top6", place <= 6);
      continue;
    }
    let won = false;
    if (place >= 3 && place <= 8) {
      const seed = order.map((i) => l.clubs[i]!);
      const [best, worst] = [
        settle("eliminator-5v8", seed[4]!, seed[7]!).winner,
        settle("eliminator-6v7", seed[5]!, seed[6]!).winner,
      ].sort((x, y) => seed.indexOf(x) - seed.indexOf(y)) as [string, string];
      const [f1, f2] = [settle("semi-3", seed[2]!, worst).winner, settle("semi-4", seed[3]!, best).winner].sort(
        (x, y) => seed.indexOf(x) - seed.indexOf(y),
      ) as [string, string];
      won = settle("final", f1, f2).winner === c;
    }
    hit("automatic_promotion", place <= 2);
    hit("playoffs", place >= 3 && place <= 8);
    hit("playoff_winner", won);
    hit("promotion", place <= 2 || won);
  }
  return new Map(
    [...totals].map(([k, [a, b]]) => [
      k,
      { p: a / RARE_SEASONS, se: Math.sqrt(Math.max(0, b / RARE_SEASONS - (a / RARE_SEASONS) ** 2) / RARE_SEASONS) },
    ]),
  );
};

/* ---------- write everything the contract asks for ---------- */
const sumTo = (v: Uint32Array, from: number, to: number) => v.slice(from, to).reduce((a, b) => a + b, 0);
const clubs: ClubForecast[] = leagues.flatMap((l) =>
  l.clubs.map((c, i) => {
    const r = l.now.get(c)!;
    const N = l.clubs.length;
    const remaining = l.left.filter((f) => f.h === i || f.a === i).length;
    const max = +r.points! + 3 * remaining;
    // Points alone: a safe test for "impossible", since it never rules out too much.
    const canReach = (pos: number) => l.clubs.filter((o) => o !== c && +l.now.get(o)!.points! > max).length < pos;
    const canFallTo = (pos: number) =>
      l.clubs.filter(
        (o, j) =>
          o !== c && +l.now.get(o)!.points! + 3 * l.left.filter((f) => f.h === j || f.a === j).length >= +r.points!,
      ).length >=
      pos - 1;
    const pos = l.positions[i]!;
    const top = (k: number) => prob(sumTo(pos, 0, k), canReach(k));
    return {
      slug: c,
      competition: l.comp,
      now: {
        position: +r.position!,
        played: +r.played!,
        won: +r.won!,
        drawn: +r.drawn!,
        lost: +r.lost!,
        goals_for: +r.goals_for!,
        goals_against: +r.goals_against!,
        points: +r.points!,
        points_deducted: +r.points_deducted!,
      },
      strength: { attack: Math.exp(theta[ix.get(c)!]!), defence: Math.exp(-theta[n + ix.get(c)!]!) },
      points: { ...range(l.points[i]!), min_possible: +r.points!, max_possible: max },
      positions: [...pos].map((x) => x / SIMS),
      events: {
        title: top(1),
        ...(l.comp === PL
          ? { top4: top(4), top6: top(6) }
          : {
              automatic_promotion: top(2),
              playoffs: prob(sumTo(pos, 2, 8), canReach(8)),
              playoff_winner: prob(promotedCount.get(`po|${c}`) ?? 0, canReach(8)),
              promotion: prob(promotedCount.get(c) ?? 0, canReach(8)),
            }),
        relegation: prob(sumTo(pos, N - 3, N), canFallTo(N - 2)),
      },
      trajectory: l.weeks.map((mw, w) => ({ matchweek: mw, ...range(l.paths[w]![i]!) })),
    };
  }),
);

// Replace a count by the steered estimate wherever counting saw too little.
const TOO_FEW = 100 / SIMS;
const estimates: { club: string; event: EventKey; p: number; relative: number }[] = [];
for (const c of clubs) {
  const thin = (Object.entries(c.events) as [EventKey, Prob][]).filter(([, q]) => q.possible && q.p < TOO_FEW);
  if (!thin.length) continue;
  const l = leagues.find((x) => x.comp === c.competition)!;
  for (const down of [false, true]) {
    const wanted = thin.filter(([k]) => (k === "relegation") === down);
    if (!wanted.length) continue;
    const tries = [1, 2, 3.5].map((x) => rare(l, c.slug, down ? -x : x));
    for (const [k] of wanted) {
      const best = tries
        .map((t) => t.get(k)!)
        .filter((t) => t.p > 0)
        .sort((x, y) => x.se / x.p - y.se / y.p)[0];
      if (!best) continue;
      c.events[k] = {
        p: best.p,
        lo: Math.max(0, best.p - 1.96 * best.se),
        hi: best.p + 1.96 * best.se,
        possible: true,
      };
      estimates.push({ club: c.slug, event: k, p: best.p, relative: best.se / best.p });
    }
  }
}

const fixturesOut: FixtureForecast[] = fixtures.map((r) => {
  const comp = r.competition as Competition;
  const [home, away] = [slug(r.home!), slug(r.away!)];
  const base = {
    id: r.match_id!,
    competition: comp,
    matchweek: +r.matchweek!,
    kickoff_utc: r.kickoff_utc!,
    home,
    away,
    ground: r.ground!,
  };
  if (r.status === "played")
    return { ...base, status: "played", score: { home: +r.home_score!, away: +r.away_score! } };
  const [lh, la] = lambda(comp, home, away);
  const full = scoreGrid(lh, la);
  const grid = Array.from({ length: 8 }, () => Array<number>(8).fill(0));
  let likeliest = { home: 0, away: 0, p: 0 };
  full.forEach((x, h) =>
    x.forEach((p, a) => {
      grid[Math.min(h, 7)]![Math.min(a, 7)]! += p;
      if (p > likeliest.p) likeliest = { home: h, away: a, p };
    }),
  );
  const chances = (side: string, l: number) =>
    (byClub.get(side) ?? []).map((p) => {
      const g = l * (1 - OWN_GOALS) * p.goalShare,
        a = l * ASSISTED * p.assistShare;
      return {
        player: p.player,
        club: side,
        score: 1 - Math.exp(-g),
        assist: 1 - Math.exp(-a),
        involved: 1 - Math.exp(-g - a),
      };
    });
  return {
    ...base,
    status: "scheduled",
    forecast: {
      ...outcome(full),
      expected_goals: { home: lh, away: la },
      grid,
      likeliest,
      stats: { home: sideStats(lh, la), away: sideStats(la, lh) },
      formations: { home: formations.get(home) ?? [], away: formations.get(away) ?? [] },
      players: [...chances(home, lh), ...chances(away, la)].sort((x, y) => y.involved - x.involved),
    },
  };
});

const players: PlayerForecast[] = [];
for (const l of leagues) {
  const squad = [...people.values()].filter((p) => p.comp === l.comp && l.clubs.includes(p.club));
  const race = (start: (p: P) => number, share: (p: P) => number, scale: number) => {
    const top = new Float64Array(squad.length);
    const squares = new Float64Array(squad.length);
    const drawn = new Uint8Array(squad.length);
    const totals = squad.map(() => new Uint8Array(SIMS));
    const at = squad.map((p) => l.clubs.indexOf(p.club));
    for (let s = 0; s < SIMS; s++) {
      let best = 0,
        second = 0;
      for (const [i, p] of squad.entries()) {
        const t = start(p) + poisson(l.goals[at[i]!]![s]! * share(p) * scale);
        totals[i]![s] = drawn[i] = t;
        if (t > best) [best, second] = [t, best];
        else if (t > second) second = t;
      }
      // Each player against the best of the others in this season, exactly.
      for (const [i, p] of squad.entries()) {
        const rival = drawn[i] === best ? second : best;
        const q = atLeast(rival - start(p), l.goals[at[i]!]![s]! * share(p) * scale);
        top[i]! += q;
        squares[i]! += q * q;
      }
    }
    return squad.map((_, i) => ({ range: range(totals[i]!), top: averaged(top[i]!, squares[i]!) }));
  };
  const g = race(
    (p) => p.goals,
    (p) => p.goalShare,
    1 - OWN_GOALS,
  );
  const a =
    l.comp === PL
      ? race(
          (p) => p.assists ?? 0,
          (p) => p.assistShare,
          ASSISTED,
        )
      : undefined;
  squad.forEach((p, i) =>
    players.push({
      player: p.player,
      club: p.club,
      competition: l.comp,
      position: p.position,
      minutes: p.minutes,
      goals: p.goals,
      ...(a ? { assists: p.assists ?? 0, xa: p.xa, final_assists: a[i]!.range, top_assist: a[i]!.top } : {}),
      xg: p.xg,
      final_goals: g[i]!.range,
      top_scorer: g[i]!.top,
    }),
  );
}
players.sort((x, y) => y.top_scorer.p - x.top_scorer.p || y.final_goals.mean - x.final_goals.mean);

const example = [...brackets.values()].sort((x, y) => y.n - x.n)[0]!.ties;
const bracket: Bracket = {
  season: "2026/27",
  ties: TIES.map((id, k) => ({
    id,
    sides: [0, 1].map((side) =>
      [...reach]
        .filter(([key]) => key.startsWith(`${id}|${side}|`))
        .map(([key, c]) => ({ club: key.split("|")[2]!, reach: c / SIMS, win: (wins.get(key) ?? 0) / SIMS }))
        .sort((x, y) => y.reach - x.reach),
    ) as BracketTie["sides"],
    example: (({ id: _, ...t }) => t)(example[k]!),
  })),
  promoted_trios: [...trios].map(([k, c]) => ({ clubs: k.split(","), p: c / SIMS })).sort((x, y) => y.p - x.p),
  relegated_trios: [...drops]
    .map(([k, c]) => ({ competition: k.split("|")[0] as Competition, clubs: k.split("|")[1]!.split(","), p: c / SIMS }))
    .sort((x, y) => y.p - x.p),
};

/* ---------- sampled matches for the 3D view, shots taken from real shot places ---------- */
const shotPool: { x: number; y: number; xg: number }[] = [];
{
  const seen = new Set<string>();
  for (const r of await readCsv(join(RAW, "shots-1421/shots_dataset_cleaned.csv"))) {
    if (r.lega !== "Premier League" || Number(r.season) < 2018 || seen.has(r.id!)) continue;
    seen.add(r.id!);
    shotPool.push({ x: Number(r.X) * 105, y: Number(r.Y) * 68, xg: Number(r["xG Understat"]) });
  }
}
const meanXg = shotPool.reduce((s, x) => s + x.xg, 0) / shotPool.length;
const goalMinutes = goalRows.filter((r) => r.season === "2026").map((r) => Math.min(90, Number(r.minute)));
const live = (lh: number, la: number, h: number, a: number, t: number) => {
  const left = Math.max(0, (90 - t) / 90);
  const [ph, pa] = [pmf(lh * left), pmf(la * left)];
  const out = { t, home: 0, draw: 0, away: 0 };
  ph.forEach((x, i) =>
    pa.forEach((y, j) => {
      const d = h + i - a - j;
      out[d > 0 ? "home" : d < 0 ? "away" : "draw"] += x * y;
    }),
  );
  const s = out.home + out.draw + out.away;
  return { t, home: out.home / s, draw: out.draw / s, away: out.away / s };
};
const timeline = (f: FixtureForecast, seed: number): MatchTimeline => {
  state = seed;
  const e = f.forecast!.expected_goals;
  const events: MatchEvent[] = [];
  for (const side of ["home", "away"] as const) {
    const squad = byClub.get(f[side]) ?? [];
    const outfield = squad.filter((p) => p.position !== "Goalkeeper");
    const keeper = (byClub.get(f[side === "home" ? "away" : "home"]) ?? [])
      .filter((p) => p.position === "Goalkeeper")
      .sort((x, y) => y.starts - x.starts)[0];
    const shots = poisson(f.forecast!.stats[side].shots.mean);
    const scale = e[side] / (f.forecast!.stats[side].shots.mean * meanXg);
    for (let i = 0; i < shots; i++) {
      const s = shotPool[Math.floor(rand() * shotPool.length)]!;
      const xg = Math.min(0.95, s.xg * scale);
      const t = Math.min(90, goalMinutes[Math.floor(rand() * goalMinutes.length)]! - 1 + rand());
      const p = pick(outfield, (x) => x.goalShare);
      const goal = rand() < xg;
      const helper =
        rand() < ASSISTED
          ? pick(
              outfield.filter((x) => x !== p),
              (x) => x.assistShare,
            ).player
          : undefined;
      events.push({
        t,
        side,
        type: goal ? "goal" : "shot",
        player: p.player,
        ...(helper ? { assist: helper } : {}),
        xg,
        x: s.x,
        y: s.y,
      });
      if (!goal && keeper && rand() < 0.27)
        events.push({
          t: t + 0.02,
          side: side === "home" ? "away" : "home",
          type: "save",
          player: keeper.player,
          x: 103,
          y: 34,
        });
    }
    for (let i = poisson(f.forecast!.stats[side].yellow_cards.mean); i > 0; i--)
      events.push({ t: 5 + rand() * 85, side, type: "yellow", player: pick(outfield, (x) => x.minutes ?? 1).player });
  }
  events.sort((x, y) => x.t - y.t);
  const score = { home: 0, away: 0 };
  const win_probability = [];
  for (let t = 0, i = 0; t <= 90; t++) {
    for (; i < events.length && events[i]!.t <= t; i++) if (events[i]!.type === "goal") score[events[i]!.side]++;
    win_probability.push(live(e.home, e.away, score.home, score.away, t));
  }
  return { fixture_id: f.id, seed, score, events, win_probability };
};
const upcoming = fixturesOut
  .filter((f) => f.status === "scheduled")
  .sort((x, y) => x.kickoff_utc.localeCompare(y.kickoff_utc));
const timelines = [
  ...upcoming.filter((f) => f.competition === PL).slice(0, 10),
  ...upcoming.filter((f) => f.competition === CH).slice(0, 12),
].flatMap((f) => [1, 2, 3].map((k) => timeline(f, Number(f.id) * 10 + k)));

const order: Record<string, number> = { Goalkeeper: 0, Defender: 1, Midfielder: 2, Forward: 3 };
const squads: Squad[] = registry.map((c) => {
  const mates = (byClub.get(c.slug) ?? [])
    .filter((p) => !p.left)
    .sort((x, y) => y.starts - x.starts || (y.minutes ?? 0) - (x.minutes ?? 0));
  const eleven = [
    mates.find((p) => p.position === "Goalkeeper")!,
    ...mates.filter((p) => p.position !== "Goalkeeper").slice(0, 10),
  ];
  return {
    club: c.slug,
    eleven: eleven
      .map((p) => ({ player: p.player, position: p.position! }))
      .sort((x, y) => order[x.position]! - order[y.position]!),
  };
});

const season: SeasonForecast = {
  model: "baseline-v0",
  generated_at: new Date().toISOString(),
  data_through: dataThrough,
  simulations: SIMS,
  limits: [
    "Club strength is one fixed number per club, so the forecast is more certain than it should be.",
    "Injuries, suspensions, transfers and new managers are not considered.",
    "Championship match statistics use Premier League patterns.",
    "Formations come from each club's last recorded top-flight season; clubs without one have none.",
    "Heatmaps describe how a role usually plays (2017/18 data), not one named player.",
    "Chances below one in a thousand come from steered simulation, which is exact on average but carries its own sampling error, shown as the interval.",
    "Level clubs are split by points, goal difference and goals, then at random.",
    "Player ratings see goals, assists, shots, saves, fouls, cards and the result, not passing or positioning.",
    "Championship ratings rest on starts, goals, expected assists, saves and results only: shots, tackles and minutes per player are not recorded there.",
  ],
  clubs,
};

await mkdir(OUT, { recursive: true });
await Promise.all(
  Object.entries({ season, fixtures: fixturesOut, players, bracket, timelines, squads, heatmaps }).map(([k, v]) =>
    Bun.write(
      join(OUT, `${k}.json`),
      JSON.stringify(v, (_, x) => (typeof x === "number" && !Number.isInteger(x) ? Number(x.toPrecision(5)) : x)),
    ),
  ),
);

/* ---------- summary ---------- */
const pct = (p: Prob) =>
  p.p ? `${(100 * p.p).toFixed(1)}%` : p.possible ? `<${(100 * p.hi).toFixed(3)}%` : "impossible";
const show = (comp: Competition, key: "title" | "relegation" | "promotion", k = 6) =>
  console.log(
    `${comp} ${key}: ${clubs
      .filter((c) => c.competition === comp)
      .sort((x, y) => y.events[key]!.p - x.events[key]!.p)
      .slice(0, k)
      .map((c) => `${c.slug} ${pct(c.events[key]!)}`)
      .join(", ")}`,
  );
console.log(`fit on ${history.length} matches through ${dataThrough}; rho ${rho.toFixed(2)}; ${SIMS} seasons`);
show(PL, "title");
show(PL, "relegation", 8);
show(CH, "title");
show(CH, "promotion", 8);
show(CH, "relegation", 8);
console.log(
  "top scorer:",
  players
    .filter((p) => p.competition === PL)
    .slice(0, 5)
    .map((p) => `${p.player} ${pct(p.top_scorer)} (${p.final_goals.mean.toFixed(1)})`)
    .join(", "),
);
console.log(
  "top assist:",
  players
    .filter((p) => p.top_assist)
    .sort((x, y) => y.top_assist!.p - x.top_assist!.p)
    .slice(0, 5)
    .map((p) => `${p.player} ${pct(p.top_assist!)} (${p.final_assists!.mean.toFixed(1)})`)
    .join(", "),
);
const unseen = clubs.flatMap((c) => Object.values(c.events)).filter((q) => q.possible && q.p === 0).length;
estimates.sort((x, y) => x.p - y.p);
console.log(
  `rare club events estimated: ${estimates.length}, still without a figure: ${unseen}, median relative error ${(100 * estimates.map((e) => e.relative).sort((x, y) => x - y)[estimates.length >> 1]!).toFixed(0)}%`,
);
console.log(
  "rarest:",
  estimates
    .slice(0, 4)
    .map((e) => `${e.club} ${e.event} ${e.p.toExponential(1)}`)
    .join(", "),
);
// The steered method must agree with plain counting where counting works.
for (const [slugName, k, x] of [
  ["liverpool", "title", 1],
  ["everton", "relegation", -1],
  ["norwich-city", "promotion", 1],
] as const) {
  const c = clubs.find((q) => q.slug === slugName)!;
  const r = rare(
    leagues.find((q) => q.comp === c.competition)!,
    slugName,
    x,
  ).get(k)!;
  console.log(
    `check ${slugName} ${k}: counted ${pct(c.events[k]!)}, steered ${(100 * r.p).toFixed(1)}% +/- ${(196 * r.se).toFixed(1)}`,
  );
}
console.log(
  "example bracket:",
  example
    .map((t) => `${t.home} v ${t.away} ${t.legs.map((l) => `${l.score.home}-${l.score.away}`).join("/")} > ${t.winner}`)
    .join(" | "),
);
