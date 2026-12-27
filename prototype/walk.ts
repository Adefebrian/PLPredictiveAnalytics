/**
 * Whole seasons to walk through: the engine's journeys when the file is there, the
 * stand-in when it is not. Every goal of a season gets a minute, a scorer and an
 * assist here, once, so the list of the day, the match in 3D and the scorers' table
 * at the end all tell the same story.
 */
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import type {
  BracketTie,
  Competition,
  FixtureForecast,
  Journey,
  MatchReport,
  PlayerForecast,
  SeasonForecast,
} from "../contracts/forecast.ts";
import { type Ready, rng, type Settled, SIMS, standIn } from "./standin.ts";

/** Minute, side (0 home, 1 away), scorer and assist; -1 when nobody assisted, -2 when the record does not say. */
export type Goal = [t: number, side: 0 | 1, player: number, assist: number];
export type WalkMatch = {
  /** The drawing of the match this is, when it is one that can be watched at once. */ d?: number;
  id: string;
  c: 0 | 1;
  k: string;
  h: string;
  a: string;
  s: [number, number];
  p: [number, number, number];
  g: Goal[];
};
export type Leader = { player: string; club: string; competition: Competition; n: number };
export type Walk = {
  standin: boolean;
  /** Below this chance the stand-in has counted nothing. */ floor: number;
  of: number;
  season: number;
  typical: number;
  players: string[];
  matches: WalkMatch[];
  slugs: string[];
  /** Per day and club, in the order of `slugs`: place, points, goals for, goals against, title, relegation, top four or promotion, expected points. */
  days: { date: string; played: number; v: number[][] }[];
  playoffs: BracketTie["example"][];
  outcome: Journey["outcome"];
  scorers: Leader[];
  assists: Leader[];
};
type Src = {
  season: SeasonForecast;
  fixtures: FixtureForecast[];
  players: PlayerForecast[];
  reports: MatchReport[];
  /** The matches that can be watched at once; the seasons are made of these. */ ready: Map<string, Ready[]>;
};

const rate = (p: number) => -Math.log(1 - Math.min(p, 0.999));
const hash = (s: string) => {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  return x >>> 0;
};

/** Names every goal. Players the engine lists as leading end on exactly the engine's number. */
function cast(J: Journey, S: Src) {
  const fx = new Map(S.fixtures.map((f) => [f.id, f])),
    rep = new Map(S.reports.map((r) => [r.fixture_id, r])),
    r = rng(J.seed + 99),
    names: string[] = [],
    idx = new Map<string, number>(),
    id = (n: string) => {
      let i = idx.get(n);
      if (i == null) {
        i = names.push(n) - 1;
        idx.set(n, i);
      }
      return i;
    };
  const key = (p: string, c: string) => `${p}|${c}`,
    now = new Map(S.players.map((p) => [key(p.player, p.club), p])),
    pick = <T>(v: readonly T[], w: (t: T) => number): T | undefined => {
      const q = v.map((t) => Math.max(0, w(t))),
        sum = q.reduce((a, b) => a + b, 0);
      if (sum <= 0) return undefined;
      let u = r() * sum;
      for (let i = 0; i < v.length; i++) {
        u -= q[i]!;
        if (u <= 0 && q[i]! > 0) return v[i];
      }
      return v.findLast((_, i) => q[i]! > 0);
    };
  type Slot = { m: number; side: 0 | 1; club: string; t: number; who?: string; by?: string | null };
  const slots: Slot[] = [],
    sheet = (s: Slot) => {
      const R = rep.get(J.results[s.m]!.fixture_id);
      return R ? (s.side ? R.away : R.home) : undefined;
    };
  J.results.forEach((x: Settled, m) => {
    const f = fx.get(x.fixture_id)!,
      own = x.drawing == null ? null : S.ready.get(x.fixture_id)?.find((q) => q.sample === x.drawing);
    if (own) {
      for (const g of own.goals)
        slots.push({ m, side: g.side, club: g.side ? f.away : f.home, t: g.t, who: g.player, by: g.assist ?? null });
      return;
    } // the match that is shown has scorers of its own
    const R = rep.get(x.fixture_id),
      busy: number[] = [];
    ([x.home, x.away] as const).forEach((n, side) => {
      const b = R ? (side ? R.goal_bands.away : R.goal_bands.home) : [1, 1, 1, 1, 1, 1];
      for (let g = 0; g < n; g++) {
        let t = 0;
        for (let k = 0; k < 14; k++) {
          t = Math.min(89.8, pick([0, 1, 2, 3, 4, 5], (q) => b[q]!)! * 15 + 0.2 + r() * 14.7);
          if (busy.every((q) => Math.abs(q - t) > 0.7)) break;
        }
        busy.push(t);
        slots.push({ m, side: side as 0 | 1, club: side ? f.away : f.home, t: +t.toFixed(3) });
      }
    });
  });
  // the names the engine already decided go first, spread over their club's goals
  const need = (list: { player: string; club: string; n: number }[], have: (p: PlayerForecast) => number | undefined) =>
      list.map((l) => ({
        ...l,
        n: Math.max(0, l.n - (have(now.get(key(l.player, l.club)) ?? ({} as PlayerForecast)) ?? 0)),
      })),
    fixedG = need(
      J.top_scorers.map((t) => ({ ...t, n: t.goals })),
      (p) => p.goals,
    ),
    fixedA = need(
      J.top_assists.map((t) => ({ ...t, n: t.assists })),
      (p) => p.assists,
    ),
    listedG = new Set(fixedG.map((l) => key(l.player, l.club))),
    listedA = new Set(fixedA.map((l) => key(l.player, l.club)));
  for (const l of fixedG) {
    const open = slots.filter((s) => s.club === l.club && !s.who);
    for (let k = 0; k < l.n && open.length; k++) open.splice(Math.floor(r() * open.length), 1)[0]!.who = l.player;
  }
  const squad = (s: Slot) => {
      const t = sheet(s);
      return t ? [...t.players].sort((a, b) => (b.starts ?? 0) - (a.starts ?? 0)).slice(0, 16) : [];
    },
    blind = new Set(S.players.filter((p) => p.assists == null).map((p) => p.club));
  for (const s of slots)
    s.who ??=
      pick(squad(s), (p) => (listedG.has(key(p.player, s.club)) ? 0 : rate(p.score)))?.player ?? "Unknown player";
  for (const l of fixedA) {
    const open = slots.filter((s) => s.club === l.club && s.by === undefined && s.who !== l.player);
    for (let k = 0; k < l.n && open.length; k++) open.splice(Math.floor(r() * open.length), 1)[0]!.by = l.player;
  }
  for (const s of slots)
    if (s.by === undefined) {
      const v = squad(s),
        f = fx.get(J.results[s.m]!.fixture_id)!.forecast!,
        xg = s.side ? f.expected_goals.away : f.expected_goals.home,
        helped = Math.min(0.92, v.reduce((a, p) => a + rate(p.assist), 0) / Math.max(0.2, xg));
      s.by =
        r() < helped
          ? (pick(v, (p) => (p.player === s.who || listedA.has(key(p.player, s.club)) ? 0 : rate(p.assist)))?.player ??
            null)
          : null;
    }
  const count = (f: (s: Slot) => string | null | undefined, have: (p: PlayerForecast) => number | undefined) => {
    const n = new Map<string, number>();
    for (const s of slots) {
      const w = f(s);
      if (w) n.set(key(w, s.club), (n.get(key(w, s.club)) ?? 0) + 1);
    }
    return S.players
      .filter((p) => have(p) != null)
      .map((p) => ({
        player: p.player,
        club: p.club,
        competition: p.competition,
        n: have(p)! + (n.get(key(p.player, p.club)) ?? 0),
      }))
      .sort((a, b) => b.n - a.n || a.player.localeCompare(b.player));
  };
  const lead = (v: Leader[]) =>
    (["Premier League", "Championship"] as const).flatMap((c) => v.filter((x) => x.competition === c).slice(0, 10));
  const goals: Goal[][] = J.results.map(() => []);
  for (const s of slots) goals[s.m]!.push([s.t, s.side, id(s.who!), s.by ? id(s.by) : blind.has(s.club) ? -2 : -1]);
  goals.forEach((g) => g.sort((a, b) => a[0] - b[0]));
  return {
    names,
    goals,
    scorers: lead(
      count(
        (s) => s.who,
        (p) => p.goals,
      ),
    ),
    assists: lead(
      count(
        (s) => s.by,
        (p) => p.assists,
      ),
    ),
  };
}

/** One walker per forecast folder, each with its own memory: the base and the live forecast never answer for one another. */
export function walker() {
  let made: { key: string; list: Promise<{ journeys: Journey[]; standin: boolean }> } | null = null;
  const walks = new Map<string, Walk>();
  let cast0: PlayerForecast[] | null = null;
  /** `paths`: where journeys.json may be, first one that exists wins. */
  async function journeys(paths: string[], S: Src, cache: string) {
    let path = "",
      stamp = `standin 2 ${S.season.model} ${S.season.generated_at} ${S.fixtures.length} ${hash([...S.ready].map(([id, v]) => `${id}:${v.map((r) => `${r.sample}-${r.home}-${r.away}`).join("/")}`).join(" "))}`;
    if (!S.ready.size)
      for (const p of paths) {
        const f = Bun.file(p);
        if (await f.exists()) {
          path = p;
          stamp = `${p} ${f.lastModified}`;
          break;
        }
      }
    if (made?.key !== stamp) {
      walks.clear();
      made = {
        key: stamp,
        list: (async () => {
          if (path) return { journeys: (await Bun.file(path).json()) as Journey[], standin: false };
          const file = join(cache, `standin-${hash(stamp).toString(16)}.json`),
            f = Bun.file(file);
          if (await f.exists()) return { journeys: (await f.json()) as Journey[], standin: true };
          const list = await standIn(S.season, S.fixtures, S.ready);
          await mkdir(cache, { recursive: true });
          await Bun.write(file, JSON.stringify(list));
          return { journeys: list, standin: true };
        })(),
      };
    }
    return { ...(await made.list), key: made.key };
  }

  const sig = (v: number) =>
    v <= 0 ? 0 : v >= 1 ? 1 : v > 0.5 ? 1 - Number((1 - v).toPrecision(4)) : Number(v.toPrecision(4));
  async function walk(n: number, paths: string[], S: Src, cache: string): Promise<Walk | null> {
    const { journeys: list, standin, key } = await journeys(paths, S, cache),
      J = list[n];
    if (!J) return null;
    if (cast0 !== S.players) {
      walks.clear();
      cast0 = S.players;
    } // new player rows, new scorers
    const k = `${key}#${n}`;
    let w = walks.get(k);
    if (w) return w;
    const kick = new Map(S.fixtures.map((f) => [f.id, f.kickoff_utc]));
    let from = 0; // within a day, the order of the clock
    for (const d of J.days) {
      J.results.splice(
        from,
        d.played - from,
        ...J.results
          .slice(from, d.played)
          .sort((a, b) => kick.get(a.fixture_id)!.localeCompare(kick.get(b.fixture_id)!)),
      );
      from = d.played;
    }
    const c = cast(J, S),
      fx = new Map(S.fixtures.map((f) => [f.id, f])),
      slugs = S.season.clubs.map((x) => x.slug);
    w = {
      standin,
      floor: standin ? 1 / SIMS : 0,
      of: list.length,
      season: n,
      typical: J.typical,
      players: c.names,
      slugs,
      matches: J.results.map((x: Settled, i) => {
        const f = fx.get(x.fixture_id)!,
          p = f.forecast;
        return {
          ...(x.drawing == null ? {} : { d: x.drawing }),
          id: f.id,
          c: f.competition === "Premier League" ? 0 : 1,
          k: f.kickoff_utc,
          h: f.home,
          a: f.away,
          s: [x.home, x.away],
          p: p ? [p.home, p.draw, p.away] : [0, 0, 0],
          g: c.goals[i]!,
        };
      }),
      days: J.days.map((d) => ({
        date: d.date,
        played: d.played,
        v: slugs.map((s) => {
          const q = d.clubs[s]!;
          return [
            q.position,
            q.points,
            q.goals_for,
            q.goals_against,
            sig(q.title),
            sig(q.relegation),
            sig(q.top4 ?? q.promotion ?? 0),
            +q.points_mean.toFixed(1),
          ];
        }),
      })),
      playoffs: J.playoffs,
      outcome: J.outcome,
      scorers: c.scorers,
      assists: c.assists,
    };
    walks.set(k, w);
    return w;
  }
  return { journeys, walk };
}
