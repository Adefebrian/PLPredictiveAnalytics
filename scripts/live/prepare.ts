// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/**
 * The data of a live run: new results beside the frozen ones, checked, in a folder of their own.
 * Everything before the morning of the base stays as the base had it, so both start from the same past.
 */
import { parseCsv, type Row } from "../data/lib/csv.ts";

export type Held = { fixture_id: string; reason: string };
export type Tables = Record<"matches" | "goals" | "cards" | "match-xg" | "player-match-xg" | "squads", Row[]>;
/** Another source's scores: "league|home|away" to "2-1". */
export type Scores = Map<string, string>;

const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
export const toCsv = (rows: Row[]) => {
  const head = Object.keys(rows[0]!);
  return [head, ...rows.map((r) => head.map((h) => r[h] ?? ""))].map((r) => r.map(cell).join(",")).join("\n") + "\n";
};
export const fromCsv = parseCsv;

const NOW = "2026";
const played = (r: Row) => r.status === "played";
const next = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Rows of the base for everything before `morning`, new rows after it. Says how many old rows the source has changed since. */
export function pinned(base: Row[], fresh: Row[], morning: string): { rows: Row[]; revised: number } {
  const old = (r: Row) => (r.date_uk ?? "") < morning;
  // Whole rows are counted: two goals or cards of one man in one minute are two rows.
  const had = new Map<string, number>();
  for (const r of base.filter(old)) {
    const k = JSON.stringify(r);
    had.set(k, (had.get(k) ?? 0) + 1);
  }
  let revised = 0;
  for (const r of fresh.filter(old)) {
    const k = JSON.stringify(r),
      n = had.get(k) ?? 0;
    if (n) had.set(k, n - 1);
    else revised++;
  }
  return { rows: [...base.filter(old), ...fresh.filter((r) => !old(r))], revised };
}

/** Matches of the base are never lost or changed: a played one stays as it was, whatever the source says now. */
export function pinnedMatches(base: Row[], fresh: Row[]): { rows: Row[]; revised: string[] } {
  const was = new Map(base.filter(played).map((r) => [r.match_id!, r]));
  const revised: string[] = [];
  const rows = fresh.map((r) => {
    const b = was.get(r.match_id!);
    if (!b) return r;
    if (!played(r) || r.home_score !== b.home_score || r.away_score !== b.away_score) revised.push(r.match_id!);
    return b;
  });
  if (rows.length !== base.length) throw new Error(`the source lists ${rows.length} matches, the base ${base.length}`);
  return { rows, revised };
}

/** New results that do not pass, with the reason in plain words. `others`: named sources with their scores. */
export function odd(t: Tables, isNew: (r: Row) => boolean, others: Record<string, Scores>, now: string): Held[] {
  const out: Held[] = [];
  const goals = Map.groupBy(t.goals, (r) => r.match_id!);
  for (const m of t.matches.filter((r) => played(r) && isNew(r))) {
    const no = (reason: string) => out.push({ fixture_id: m.match_id!, reason });
    const score = [m.home_score!, m.away_score!];
    if (!score.every((x) => /^\d{1,2}$/.test(x))) {
      no("It is marked as finished but has no score.");
      continue;
    }
    if (m.kickoff_utc! > now) {
      no("It has a result before its kick-off time.");
      continue;
    }
    const [h, a] = score.map(Number) as [number, number];
    if (Number(m.half_time_home) > h || Number(m.half_time_away) > a) {
      no("The half-time score is higher than the final score.");
      continue;
    }
    if (Math.max(h, a) > 12) {
      no(`The score ${h}-${a} is higher than any on record.`);
      continue;
    }
    const g = goals.get(m.match_id!) ?? [];
    const by = [m.home, m.away].map((c) => g.filter((r) => r.club === c).length) as [number, number];
    if (by[0] !== h || by[1] !== a) {
      no(`The score is ${h}-${a}, but the list of goals says ${by[0]}-${by[1]}.`);
      continue;
    }
    const key = `${m.competition}|${m.home}|${m.away}`;
    const against = Object.entries(others).filter(([, s]) => s.has(key) && s.get(key) !== `${h}-${a}`);
    if (against.length)
      no(`Sources disagree: ${h}-${a} here, ${against.map(([n, s]) => `${s.get(key)} in ${n}`).join(", ")}.`);
  }
  return out;
}

/** The held matches as if they were still to play: their goals and cards leave the men's totals too. */
export function hold(t: Tables, held: Held[]): Tables {
  const ids = new Set(held.map((h) => h.fixture_id));
  if (!ids.size) return t;
  const off = (rows: Row[], name: string, field: string, squads: Row[], unless: (r: Row) => boolean) => {
    for (const r of rows.filter((r) => ids.has(r.match_id!) && !unless(r))) {
      const man = squads.find((s) => s.season === NOW && s.club === r.club && s.player === r[name]);
      if (man) man[field] = String(Math.max(0, Number(man[field]) - 1));
    }
  };
  const squads = t.squads.map((r) => ({ ...r }));
  off(t.goals, "scorer", "goals", squads, (r) => /own/i.test(r.goal_kind!));
  off(
    t.cards.filter((r) => r.card === "yellow"),
    "player",
    "yellow_cards",
    squads,
    () => false,
  );
  off(
    t.cards.filter((r) => r.card !== "yellow"),
    "player",
    "red_cards",
    squads,
    () => false,
  );
  const rest = (rows: Row[]) => rows.filter((r) => !ids.has(r.match_id!));
  return {
    matches: t.matches.map((r) =>
      ids.has(r.match_id!)
        ? { ...r, status: "scheduled", home_score: "", away_score: "", half_time_home: "", half_time_away: "" }
        : r,
    ),
    goals: rest(t.goals),
    cards: rest(t.cards),
    "match-xg": rest(t["match-xg"]),
    "player-match-xg": rest(t["player-match-xg"]),
    squads,
  };
}

/** A match still to play cannot lie in the past: it goes to the day after the last result, until the source gives a new date. */
export function ahead(matches: Row[]): Row[] {
  const last = matches
    .filter(played)
    .map((r) => r.date_uk!)
    .sort()
    .at(-1)!;
  return matches.map((r) => (played(r) || r.date_uk! > last ? r : { ...r, date_uk: next(last) }));
}

/**
 * The league table of the matches that count. The engine starts every simulated season from this file, so a match held
 * back must be missing here too. Deductions, and the order of clubs level on goals, are the published ones.
 */
export function league(matches: Row[], published: Row[]): Row[] {
  const sum = new Map(
    published.map((r) => [r.club!, { played: 0, won: 0, drawn: 0, lost: 0, goals_for: 0, goals_against: 0 }]),
  );
  for (const m of matches.filter(played))
    for (const [name, gf, ga] of [
      [m.home!, m.home_score, m.away_score],
      [m.away!, m.away_score, m.home_score],
    ] as const) {
      const t = sum.get(name)!,
        d = Number(gf) - Number(ga);
      t.played++;
      t.goals_for += Number(gf);
      t.goals_against += Number(ga);
      t[d > 0 ? "won" : d === 0 ? "drawn" : "lost"]++;
    }
  const rows = published.map((r) => {
    const t = sum.get(r.club!)!,
      less = Number(r.points_deducted || 0);
    return { r, t, points: 3 * t.won + t.drawn - less, less, d: t.goals_for - t.goals_against };
  });
  return [...new Set(published.map((r) => r.competition!))].flatMap((c) =>
    rows
      .filter((x) => x.r.competition === c)
      .sort((a, b) => b.points - a.points || b.d - a.d || b.t.goals_for - a.t.goals_for)
      .map((x, i) => ({
        competition: c,
        position: String(i + 1),
        club: x.r.club!,
        ...Object.fromEntries(Object.entries(x.t).map(([k, v]) => [k, String(v)])),
        goal_difference: String(x.d),
        points: String(x.points),
        points_deducted: String(x.less),
        note: x.r.note ?? "",
      })),
  );
}

/** Clubs whose published row does not follow from the results, leaving out clubs in a match that has begun and has no result yet. */
export function unlike(matches: Row[], published: Row[], now: string): string[] {
  const busy = new Set(matches.filter((r) => !played(r) && r.kickoff_utc! <= now).flatMap((r) => [r.home, r.away]));
  const own = new Map(league(matches, published).map((r) => [r.club, r]));
  return published
    .filter(
      (r) =>
        !busy.has(r.club) &&
        ["played", "goals_for", "goals_against", "points"].some((k) => Number(r[k]) !== Number(own.get(r.club)![k])),
    )
    .map((r) => r.club!);
}

/**
 * Season totals of men told for as many matches as `want` says, by club: a source that is behind, or a match held back,
 * would otherwise make every regular man look as if he had missed one. Each man keeps his share of the matches the source
 * does cover, which is an estimate. Starts say how many matches that is.
 */
export function level(
  rows: Row[],
  club: string,
  starts: string,
  fields: string[],
  want: Map<string, number>,
): { rows: Row[]; clubs: string[] } {
  const sum = new Map<string, number>();
  for (const r of rows) sum.set(r[club]!, (sum.get(r[club]!) ?? 0) + Number(r[starts] || 0));
  const by = new Map<string, number>();
  for (const [c, n] of sum) {
    const has = Math.round(n / 11),
      w = want.get(c);
    if (has > 0 && w !== undefined && w > 0 && w !== has) by.set(c, w / has);
  }
  return {
    clubs: [...by.keys()],
    rows: rows.map((r) => {
      const k = by.get(r[club]!);
      return k
        ? {
            ...r,
            ...Object.fromEntries(
              fields.filter((f) => Number(r[f])).map((f) => [f, String(Math.round(1000 * k * Number(r[f])) / 1000)]),
            ),
          }
        : r;
    }),
  };
}

const LETTERS: Record<string, string> = {
  "\u00f8": "o",
  "\u0142": "l",
  "\u0111": "d",
  "\u00df": "ss",
  "\u00e6": "ae",
  "\u0131": "i",
};
const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\u00f8\u0142\u0111\u00df\u00e6\u0131]/g, (c) => LETTERS[c]!)
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(" ");
/** One man under two spellings: every word of the shorter name is in the longer one. */
export const sameMan = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length) as [string[], string[]];
  return x.every((w) => y.includes(w));
};

/** Adds `by` to a field of the one man of a club with this name. False when nobody, or more than one, fits. */
export function credit(rows: Row[], name: string, field: string, by = 1): boolean {
  const fit = rows.filter((r) => sameMan(r.Player!, name));
  if (fit.length !== 1) return false;
  fit[0]![field] = String(Number(fit[0]![field] || 0) + by);
  return true;
}

/**
 * Men one source writes so differently that no name rule finds them: same club, same surname, and nobody else fits either
 * of the two. Returns the pairs as [name in `rows`, name in `men`].
 */
export function namesakes(rows: string[], men: string[]): [string, string][] {
  const left = rows.filter((r) => !men.some((m) => sameMan(r, m))),
    open = men.filter((m) => !rows.some((r) => sameMan(r, m)));
  const last = (n: string) => words(n).at(-1)!;
  return left.flatMap((r) => {
    const fit = open.filter((m) => last(m) === last(r));
    return fit.length === 1 && left.filter((x) => last(x) === last(r)).length === 1
      ? [[r, fit[0]!] as [string, string]]
      : [];
  });
}
