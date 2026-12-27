/**
 * Full match reports for the baseline: every unplayed match described as
 * completely as a finished one, from the forecast that forecast-v0.ts wrote.
 *
 *   bun scripts/baseline/report-v0.ts
 */
import { join, resolve } from "node:path";
import type {
  FixtureForecast,
  MatchReport,
  PlayerForecast,
  Range,
  ReportPlayer,
  TeamSheet,
} from "../../contracts/forecast.ts";
import { club } from "../data/lib/clubs.ts";
import { readCsv, type Row } from "../data/lib/csv.ts";
import { plain, same } from "../data/lib/people.ts";

const ROOT = resolve(import.meta.dir, "../..");
const RAW = join(ROOT, "data/raw");
const DIR = join(ROOT, "data/forecast/v0");
const DRAWS = 400;
const PL = "Premier League";

let state = 20261226;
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
const binomial = (n: number, p: number) => {
  let k = 0;
  for (let i = 0; i < n; i++) if (rand() < p) k++;
  return k;
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const range = (v: Float64Array): Range => {
  const s = v.slice().sort();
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
const registry = (await Bun.file(join(ROOT, "data/clubs.json")).json()) as { slug: string; name: string }[];
const slugOf = new Map(registry.map((c) => [c.name, c.slug]));
const slug = (name: string) => slugOf.get(club(name)) ?? club(name);
const [fixtures, players, squadRows, cardRows, goalRows, fbref, wiki] = await Promise.all([
  Bun.file(join(DIR, "fixtures.json")).json() as Promise<FixtureForecast[]>,
  Bun.file(join(DIR, "players.json")).json() as Promise<PlayerForecast[]>,
  readCsv(join(RAW, "nightly/squads.csv")),
  readCsv(join(RAW, "nightly/cards.csv")),
  readCsv(join(RAW, "nightly/goals.csv")),
  readCsv(join(RAW, "fbref-2627/players_data_light-2026_2027.csv")),
  readCsv(join(RAW, "wikipedia-2627/squads.csv")),
]);

/* ---------- what an action is worth, learned from 380 real matches ---------- */
type Counts = { goal: number; assist: number; onTarget: number; offTarget: number; save: number; foul: number };
const KEYS = ["goal", "assist", "onTarget", "offTarget", "save", "foul"] as const;
const empty = (): Counts => ({ goal: 0, assist: 0, onTarget: 0, offTarget: 0, save: 0, foul: 0 });
const worth = empty();
let RED = 0;
/** What a keeper loses for each goal let in; with saves it nets to zero for an ordinary keeper. */
let BEATEN = 0;
/** Each role is judged against its own average, so no position is favoured. */
type Role = "Goalkeeper" | "Defender" | "Midfielder" | "Forward";
const centre = {} as Record<Role, number>;
const spread = {} as Record<Role, number>;
/** A side's goal difference while a player is on, shared by the eleven. */
const SHARE = 1 / 11;
{
  type Ev = {
    eventName: string;
    subEventName: string;
    playerId: number;
    teamId: number;
    matchId: number;
    matchPeriod: string;
    eventSec: number;
    tags: { id: number }[];
  };
  const [events, matches, roster] = (await Promise.all(
    ["events_England", "matches_England", "players"].map((f) => Bun.file(join(RAW, `wyscout-1718/${f}.json`)).json()),
  )) as [Ev[], any[], any[]];
  const roles = new Map<number, Role>(roster.map((p) => [p.wyId, p.role.name]));
  const has = (e: Ev, id: number) => e.tags.some((t) => t.id === id);
  const kind = (e: Ev): keyof Counts | undefined => {
    if (e.eventName === "Shot" || e.subEventName === "Free kick shot" || e.subEventName === "Penalty")
      return has(e, 101) ? "goal" : has(e, 1801) ? "onTarget" : "offTarget";
    if (e.eventName === "Save attempt" && !has(e, 101)) return "save";
    if (e.eventName === "Foul") return "foul";
    return has(e, 301) ? "assist" : undefined;
  };
  // Worth = change in (we score next minus they score next) over the ten actions
  // that follow, against the same quantity just before the action.
  const AHEAD = 10;
  const after = Object.fromEntries(KEYS.map((k) => [k, [0, 0]])) as Record<keyof Counts, [number, number]>;
  const goalNext = (i: number, team: number) => {
    for (let j = i; j < Math.min(events.length, i + AHEAD); j++) {
      const e = events[j]!;
      if (e.matchId !== events[i]!.matchId || e.matchPeriod !== events[i]!.matchPeriod) return 0;
      if (kind(e) === "goal") return e.teamId === team ? 1 : -1;
    }
    return 0;
  };
  const perMatch = new Map<string, Counts>();
  events.forEach((e, i) => {
    const k = kind(e);
    if (!k) return;
    const key = `${e.matchId}|${e.playerId}`;
    const c = perMatch.get(key) ?? empty();
    c[k]++;
    perMatch.set(key, c);
    if (k === "goal" || k === "assist") return;
    const s = after[k];
    s[0] += goalNext(i + 1, e.teamId) - goalNext(Math.max(0, i - 1), e.teamId);
    s[1]++;
  });
  for (const k of ["onTarget", "offTarget", "foul"] as const) worth[k] = after[k][0] / after[k][1];
  // What follows a save is often a corner, which would make saving look harmful.
  // Its worth is the goal prevented: how often a shot on target goes in.
  const scored = events.filter((e) => kind(e) === "goal").length;
  worth.save = scored / (scored + after.onTarget[1]);
  BEATEN = -(1 - worth.save);
  // A goal is split between scorer and creator by how good the chance already was.
  const shots = new Map<string, { xg: number; assisted: boolean }>();
  for (const r of await readCsv(join(RAW, "shots-1421/shots_dataset_cleaned.csv")))
    if (r.lega === PL && String(r.result) === "1")
      shots.set(r.id!, {
        xg: Number(r["xG Understat"]),
        assisted: Boolean(r.player_assisted) && r.player_assisted !== "nan",
      });
  const chance = mean([...shots.values()].filter((s) => s.assisted).map((s) => s.xg));
  worth.goal = 1 - chance;
  worth.assist = chance;

  const reds: number[] = [];
  const values = Map.groupBy([] as { role: Role; v: number }[], (x) => x.role);
  for (const m of matches) {
    const sides = Object.values(m.teamsData) as any[];
    for (const t of sides) {
      const o = sides.find((x) => x !== t);
      // A side that made no change is recorded as the text "null".
      const subs: any[] = Array.isArray(t.formation.substitutions) ? t.formation.substitutions : [];
      const off = new Map(subs.map((s: any) => [s.playerOut, s.minute]));
      const on = [
        ...t.formation.lineup.map((p: any) => ({ id: p.playerId, m: off.get(p.playerId) ?? 90 })),
        ...subs.map((s) => ({ id: s.playerIn, m: 90 - s.minute })),
      ];
      for (const p of on) {
        const c = perMatch.get(`${m.wyId}|${p.id}`) ?? empty();
        const role = roles.get(p.id);
        if (!role) continue;
        const v =
          KEYS.reduce((s, k) => s + c[k] * worth[k], 0) +
          ((t.score - o.score) * Math.max(0, p.m as number) * SHARE) / 90 +
          (role === "Goalkeeper" ? (BEATEN * o.score * Math.max(0, p.m as number)) / 90 : 0);
        values.set(role, [...(values.get(role) ?? []), { role, v }]);
      }
      const sent = (x: any) => x.formation.lineup.filter((p: any) => p.redCards !== "0").length;
      if (sent(t) > sent(o)) reds.push(t.score - o.score);
    }
  }
  RED = Math.min(0, mean(reds));
  const off = new Map([...values].map(([role, list]) => [role, mean(list.map((x) => x.v))]));
  const sd = (list: { role: Role; v: number }[]) => Math.sqrt(mean(list.map((x) => (x.v - off.get(x.role)!) ** 2)));
  // Outfield roles share one scale, so a goal is worth the same to a defender and
  // a forward. Keepers are measured by other actions and need their own.
  const outfield = sd([...values].filter(([r]) => r !== "Goalkeeper").flatMap(([, l]) => l));
  for (const [role, list] of values) {
    centre[role] = off.get(role)!;
    spread[role] = role === "Goalkeeper" ? sd(list) : outfield;
  }
}
/** 6.5 is an average player-match in that role and 0.7 one standard deviation, both measured. */
const rate = (value: number, role: Role) =>
  Math.min(10, Math.max(0, 6.5 + (0.7 * (value - centre[role])) / spread[role]));
/** What the counted actions cannot see. Gumbel noise makes "best player" exact, so never zero. */
const UNSEEN = 0.35;

/* ---------- each player's season so far ---------- */
const played = new Map<string, number>();
for (const f of fixtures)
  if (f.status === "played") for (const s of [f.home, f.away]) played.set(s, (played.get(s) ?? 0) + 1);
const line = new Map<string, Row>();
for (const r of squadRows) if (r.season === "2026") line.set(`${slug(r.club!)}|${r.player}`, r);
/** Championship starts, and who has left either division's clubs. */
const article = Map.groupBy(wiki, (r) => r.club!);
const fb = new Map<string, Row>();
for (const r of fbref) if (/Premier League/.test(r.Comp!)) fb.set(`${slug(r.Squad!)}|${plain(r.Player!)}`, r);
const cards = new Map<string, { yellow: number; red: number }>();
for (const r of cardRows) {
  if (r.season !== "2026") continue;
  const k = `${slug(r.club!)}|${r.player}`;
  const c = cards.get(k) ?? { yellow: 0, red: 0 };
  c[r.card === "yellow" ? "yellow" : "red"]++;
  cards.set(k, c);
}
const STATS = {
  shots: "Sh",
  shots_on_target: "SoT",
  tackles_won: "TklW",
  interceptions: "Int",
  fouls: "Fls",
  fouled: "Fld",
  crosses: "Crs",
} as const;
type Stat = keyof typeof STATS;
const position = new Map(players.map((p) => [`${p.club}|${p.player}`, p.position]));
const usual = new Map<string, Record<Stat, number>>();
for (const role of ["Goalkeeper", "Defender", "Midfielder", "Forward"]) {
  const rows = players
    .filter((p) => p.competition === PL && p.position === role)
    .map((p) => fb.get(`${p.club}|${plain(p.player)}`))
    .filter((r): r is Row => !!r);
  const nineties = rows.reduce((s, r) => s + Number(r["90s"]), 0);
  usual.set(
    role,
    Object.fromEntries(
      Object.entries(STATS).map(([k, col]) => [k, rows.reduce((s, r) => s + Number(r[col] || 0), 0) / nineties]),
    ) as Record<Stat, number>,
  );
}

type Known = {
  player: string;
  position?: string;
  yellow: number;
  red: number;
  starts?: number;
  plays?: number;
  startMinutes: number;
  rates?: Record<Stat, number>;
};
const squads = new Map<string, Known[]>();
for (const [side, mates] of Map.groupBy(players, (p) => p.club)) {
  const games = played.get(side) ?? 1;
  const known: Known[] = mates.map((p) => {
    const k = `${side}|${p.player}`;
    const c = cards.get(k) ?? { yellow: 0, red: 0 };
    const r = line.get(k);
    const base = {
      player: p.player,
      position: position.get(k),
      yellow: (c.yellow + 0.15) / (games + 2),
      red: (c.red + 0.01) / (games + 4),
      startMinutes: 80,
    };
    const w = same(p.player, article.get(side) ?? [], (x) => x.player!);
    const record = p.competition === PL ? r : w;
    if (!record) return base;
    const [starts, seen] = [Number(record.starts), Number(record.appearances)];
    // No minutes are recorded in the Championship; a usual start is assumed there.
    const minutes = p.competition === PL ? Number(record.minutes) : 80 * starts + 20 * (seen - starts);
    const bench = Math.max(0, seen - starts);
    const f = fb.get(`${side}|${plain(p.player)}`);
    const role = usual.get(p.position ?? "Midfielder")!;
    const n = Number(f?.["90s"] ?? 0);
    const begin = ((starts + 0.1) / (games + 1)) * (w?.left === "true" ? 0.002 : 1);
    return {
      ...base,
      starts: begin,
      plays:
        begin +
        (1 - begin) * Math.min(1, (bench + 0.1) / Math.max(1, games - starts + 1)) * (w?.left === "true" ? 0.002 : 1),
      startMinutes: starts ? Math.min(90, Math.max(55, (minutes - 20 * bench) / starts)) : 75,
      rates: f
        ? (Object.fromEntries(
            Object.entries(STATS).map(([s, col]) => [s, (Number(f[col] || 0) + 5 * role[s as Stat]) / (n + 5)]),
          ) as Record<Stat, number>)
        : undefined,
    };
  });
  if (known.some((p) => p.starts !== undefined)) {
    // One goalkeeper and ten others start, whatever the season record adds up to.
    for (const [group, need] of [
      [known.filter((p) => p.position === "Goalkeeper"), 1],
      [known.filter((p) => p.position !== "Goalkeeper"), 10],
    ] as const)
      for (let round = 0; round < 20; round++) {
        const total = group.reduce((s, p) => s + (p.starts ?? 0), 0);
        for (const p of group)
          if (p.starts !== undefined) {
            p.starts = Math.min(0.97, (p.starts * need) / total);
            p.plays = Math.max(p.starts + (1 - p.starts) * 0.001, p.plays!);
          }
      }
  }
  squads.set(side, known);
}

/* ---------- one report ---------- */
const minutes = goalRows.filter((r) => r.season === "2026");
const FIRST_HALF = minutes.filter((r) => r.half === "1").length / minutes.length;
const BANDS = Array.from(
  { length: 6 },
  (_, i) => minutes.filter((r) => Math.min(5, Math.floor((Number(r.minute) - 1) / 15)) === i).length / minutes.length,
);
const choose = (n: number, k: number): number => (k === 0 ? 1 : (choose(n - 1, k - 1) * n) / k);
const thin = (n: number, k: number) => choose(n, k) * FIRST_HALF ** k * (1 - FIRST_HALF) ** (n - k);
const word = (h: number, a: number) => (h > a ? "home" : h < a ? "away" : "draw");

const report = (f: FixtureForecast): MatchReport => {
  const { grid, expected_goals: xg, stats, formations } = f.forecast!;
  const cells = grid.flatMap((r, h) => r.map((p, a) => ({ h, a, p })));
  const where = (ok: (c: { h: number; a: number }) => boolean) => cells.reduce((s, c) => s + (ok(c) ? c.p : 0), 0);
  const halves = new Map<string, number>();
  const pairs: Record<string, number> = {};
  for (const x of ["home", "draw", "away"]) for (const y of ["home", "draw", "away"]) pairs[`${x}/${y}`] = 0;
  for (const { h, a, p } of cells)
    for (let i = 0; i <= h; i++)
      for (let j = 0; j <= a; j++) {
        const q = p * thin(h, i) * thin(a, j);
        halves.set(`${i}-${j}`, (halves.get(`${i}-${j}`) ?? 0) + q);
        pairs[`${word(i, j)}/${word(h, a)}`]! += q;
      }
  const [half, halfP] = [...halves].sort((x, y) => y[1] - x[1])[0]!;
  const none = grid[0]![0]!;

  // The same drawn scores feed both teams, so ratings and result cannot disagree.
  const cdf: number[] = [];
  cells.reduce((s, c) => (cdf.push(s + c.p), s + c.p), 0);
  const scores = Array.from({ length: DRAWS }, () => {
    const u = rand();
    return cells[
      Math.max(
        0,
        cdf.findIndex((c) => c >= u),
      )
    ]!;
  });
  const best = Array.from({ length: DRAWS }, () => 0);
  const weights = new Map<ReportPlayer, Float64Array>();

  const sheet = (side: "home" | "away"): TeamSheet => {
    const other = side === "home" ? "away" : "home";
    const chances = new Map(f.forecast!.players.filter((p) => p.club === f[side]).map((p) => [p.player, p]));
    const list = (squads.get(f[side]) ?? []).map((k): ReportPlayer => {
      const c = chances.get(k.player)!;
      const goals = -Math.log1p(-c.score);
      const out: ReportPlayer = {
        player: k.player,
        position: k.position,
        score: c.score,
        score_twice: -Math.expm1(-goals) - goals * Math.exp(-goals),
        assist: c.assist,
        yellow_card: -Math.expm1(-k.yellow),
        red_card: -Math.expm1(-k.red),
      };
      if (k.plays === undefined || k.starts === undefined) return out;
      out.starts = k.starts;
      out.plays = k.plays;
      const goalShare = Math.min(0.9, goals / xg[side] / k.plays);
      const assistShare = Math.min(0.9, -Math.log1p(-c.assist) / xg[side] / k.plays);
      const keeper = k.position === "Goalkeeper";
      const saves = Math.max(0.3, stats[other].shots_on_target.mean - xg[other]);
      const got = { minutes: new Float64Array(DRAWS), rating: new Float64Array(DRAWS), saves: new Float64Array(DRAWS) };
      const counts = Object.fromEntries(Object.keys(STATS).map((s) => [s, new Float64Array(DRAWS)])) as Record<
        Stat,
        Float64Array
      >;
      const w = new Float64Array(DRAWS);
      for (let d = 0; d < DRAWS; d++) {
        const s = scores[d]!;
        const [us, them] = side === "home" ? [s.h, s.a] : [s.a, s.h];
        const begins = rand() < k.starts / k.plays;
        const m = begins
          ? keeper || rand() < 0.6
            ? 90
            : Math.max(20, 2 * k.startMinutes - 90 + (rand() - 0.5) * 30)
          : 5 + rand() * 30;
        const part = Math.min(90, m) / 90;
        const g = binomial(us, goalShare * (begins ? 1 : 0.5));
        const a = binomial(us - g, assistShare * (begins ? 1 : 0.5));
        got.minutes[d] = Math.min(90, m);
        let v = g * worth.goal + a * worth.assist + (us - them) * part * SHARE;
        if (k.rates) {
          for (const x of Object.keys(STATS) as Stat[])
            if (x !== "shots" && x !== "shots_on_target") counts[x][d] = poisson(k.rates[x] * part);
          const on = g + poisson(Math.max(0, k.rates.shots_on_target * part - goals));
          const off = poisson(Math.max(0.001, (k.rates.shots - k.rates.shots_on_target) * part));
          counts.shots_on_target[d] = on;
          counts.shots[d] = on + off;
          v += (on - g) * worth.onTarget + off * worth.offTarget + counts.fouls[d]! * worth.foul;
        }
        if (keeper) {
          got.saves[d] = poisson(saves * part);
          v += got.saves[d]! * worth.save + them * part * BEATEN;
        }
        if (rand() < k.red) v += RED;
        const seen = rate(v, (k.position as Role) ?? "Midfielder");
        got.rating[d] = Math.min(10, Math.max(0, seen - UNSEEN * (Math.log(-Math.log(rand() || 1e-9)) + 0.5772)));
        w[d] = k.plays * Math.exp((seen - 6.5) / UNSEEN);
        best[d]! += w[d]!;
      }
      out.minutes = range(got.minutes);
      out.rating = range(got.rating);
      if (k.rates) for (const x of Object.keys(STATS) as Stat[]) out[x] = range(counts[x]);
      if (keeper) out.saves = range(got.saves);
      weights.set(out, w);
      return out;
    });
    list.sort((x, y) => (y.starts ?? 0) - (x.starts ?? 0) || y.score + y.assist - x.score - x.assist);
    const missing: string[] = [];
    if (f.competition !== PL)
      missing.push(
        "Shots, tackles, fouls and crosses per player are not recorded for the Championship. Ratings there rest on starts, goals, expected assists, saves and results, so their ranges are less reliable.",
      );
    else if (list.some((p) => !p.shots))
      missing.push(
        "Some players have no action record this season, so only their minutes and scoring chances are shown.",
      );
    if (list.some((p) => p.starts === undefined))
      missing.push("Some players could not be matched to a line-up record, so they have no rating or starting chance.");
    if (!formations[side].length) missing.push("No formation record is available for this club.");
    return { ...(formations[side][0] ? { formation: formations[side][0] } : {}), players: list, missing };
  };
  const [home, away] = [sheet("home"), sheet("away")];
  for (const [p, w] of weights) p.best_player = w.reduce((s, x, d) => s + x / best[d]!, 0) / DRAWS;
  return {
    fixture_id: f.id,
    half_time: { home: Number(half.split("-")[0]), away: Number(half.split("-")[1]), p: halfP },
    half_time_full_time: pairs,
    goal_bands: { home: BANDS.map((b) => b * xg.home), away: BANDS.map((b) => b * xg.away) },
    first_goal: {
      home: ((1 - none) * xg.home) / (xg.home + xg.away),
      away: ((1 - none) * xg.away) / (xg.home + xg.away),
      none,
    },
    both_score: where((c) => c.h > 0 && c.a > 0),
    clean_sheet: { home: where((c) => c.a === 0), away: where((c) => c.h === 0) },
    total_goals_at_least: Array.from({ length: 7 }, (_, i) => where((c) => c.h + c.a > i)),
    home,
    away,
  };
};

const reports = fixtures.filter((f) => f.status === "scheduled").map(report);
await Bun.write(
  join(DIR, "reports.json"),
  JSON.stringify(reports, (_, x) => (typeof x === "number" && !Number.isInteger(x) ? Number(x.toPrecision(4)) : x)),
);

console.log(
  "worth of one action:",
  Object.entries(worth)
    .map(([k, v]) => `${k} ${v.toFixed(3)}`)
    .join(", "),
  `red ${RED.toFixed(2)}`,
);
console.log(
  `average player-match ${(Object.keys(centre) as Role[]).map((r) => `${r} ${centre[r].toFixed(3)} (${spread[r].toFixed(2)})`).join(", ")}; ${reports.length} reports`,
);
const next = fixtures
  .filter((f) => f.status === "scheduled" && f.competition === PL)
  .sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc))[0]!;
const r = reports.find((x) => x.fixture_id === next.id)!;
console.log(
  `${next.home} v ${next.away}: likeliest ${next.forecast!.likeliest.home}-${next.forecast!.likeliest.away}, half-time ${r.half_time.home}-${r.half_time.away}`,
);
for (const t of [r.home, r.away]) {
  console.log(
    t.formation?.formation ?? "no formation",
    t.players
      .slice(0, 11)
      .map((p) => `${p.player} ${p.rating?.mean.toFixed(2)} (starts ${(100 * p.starts!).toFixed(0)}%)`)
      .join(", "),
  );
  console.log(
    "  smallest chances:",
    t.players
      .toSorted((a, b) => a.score - b.score)
      .slice(0, 2)
      .map(
        (p) => `${p.player} score ${(100 * p.score).toPrecision(2)}%, best ${(100 * p.best_player!).toPrecision(2)}%`,
      )
      .join("; "),
  );
}
