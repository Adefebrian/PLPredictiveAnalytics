// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
import { expect, test } from "bun:test";
import type { Row } from "../data/lib/csv.ts";
import {
  type Tables,
  ahead,
  credit,
  fromCsv,
  hold,
  league,
  level,
  namesakes,
  odd,
  pinned,
  pinnedMatches,
  sameMan,
  toCsv,
  unlike,
} from "./prepare.ts";
import { changed, isSame, olderBase, stillTrue } from "./run.ts";
import { clear } from "./shifts.ts";

const match = (id: string, day: string, score = "", more: Row = {}): Row => {
  const [h, a] = score.split("-");
  return {
    match_id: id,
    competition: "Premier League",
    season: "2026",
    kickoff_utc: `${day}T15:00:00Z`,
    date_uk: day,
    home: `H${id}`,
    away: `A${id}`,
    status: score ? "played" : "scheduled",
    home_score: h ?? "",
    away_score: a ?? "",
    half_time_home: "0",
    half_time_away: "0",
    ...more,
  };
};
const goal = (id: string, side: "H" | "A", scorer: string, kind = "goal"): Row => ({
  match_id: id,
  season: "2026",
  date_uk: "2026-12-26",
  club: `${side}${id}`,
  scorer,
  goal_kind: kind,
  minute: "9",
});
const tables = (matches: Row[], goals: Row[]): Tables => ({
  matches,
  goals,
  cards: [{ match_id: "2", club: "H2", player: "X", card: "second yellow" }],
  "match-xg": [{ match_id: "2" }],
  "player-match-xg": [],
  squads: [{ season: "2026", club: "H2", player: "X", goals: "4", yellow_cards: "2", red_cards: "1" }],
});
const NOW = "2026-12-27T00:00:00Z";

test("results the base knows never change, and a revised one is reported", () => {
  const base = [match("1", "2026-12-20", "2-1"), match("2", "2026-12-26")];
  const { rows, revised } = pinnedMatches(base, [match("1", "2026-12-20", "2-2"), match("2", "2026-12-26", "1-0")]);
  expect(rows.map((r) => `${r.home_score}-${r.away_score}`)).toEqual(["2-1", "1-0"]);
  expect(revised).toEqual(["1"]);
  expect(() => pinnedMatches(base, [match("1", "2026-12-20", "2-1")])).toThrow();
});

test("rows from before the morning of the base stay as the base had them", () => {
  const row = (day: string, xg: string): Row => ({ match_id: day, date_uk: day, home_model_xg: xg });
  const p = pinned([row("2026-12-20", "1.1")], [row("2026-12-20", "1.4"), row("2026-12-26", "0.7")], "2026-12-21");
  expect(p.rows.map((r) => r.home_model_xg)).toEqual(["1.1", "0.7"]);
  expect(p.revised).toBe(1);
  // Two equal rows are two cards in one minute, not a change.
  const two = [row("2026-12-20", "1.1"), row("2026-12-20", "1.1")];
  expect(pinned(two, two, "2026-12-21").revised).toBe(0);
  expect(pinned(two, [...two, two[0]!], "2026-12-21").revised).toBe(1);
});

const clubs = (...names: string[]): Row[] =>
  names.map((club, i) => ({
    competition: "Premier League",
    position: String(i + 1),
    club,
    played: "0",
    goals_for: "0",
    goals_against: "0",
    points: "0",
    points_deducted: "0",
  }));

test("the table holds the matches that count and no others, with deductions", () => {
  const m = [
    match("1", "2026-12-26", "2-1", { home: "A", away: "B" }),
    match("2", "2026-12-26", "1-1", { home: "B", away: "C" }),
    match("3", "2026-12-28", "", { home: "C", away: "A" }),
  ];
  const p = clubs("A", "B", "C");
  p[0]!.points_deducted = "3";
  const t = league(m, p);
  expect(t.map((r) => `${r.position} ${r.club} ${r.played} ${r.goals_for}-${r.goals_against} ${r.points}`)).toEqual([
    "1 C 1 1-1 1",
    "2 B 2 2-3 1",
    "3 A 1 2-1 0",
  ]);
  expect(unlike(m, t, NOW)).toEqual([]);
  expect(unlike(m, p, NOW).sort()).toEqual(["A", "B", "C"]);
  // While a match is on, the published row may already count it.
  expect(unlike([...m, match("4", "2026-12-26", "", { home: "A", away: "C" })], p, NOW)).toEqual(["B"]);
});

test("a source that is behind is told for the matches played, one that is level stays", () => {
  const men = (club: string, n: number): Row[] =>
    [...Array(11)].map((_, i) => ({ club, player: `${i}`, starts: String(n), minutes: String(90 * n) }));
  const { rows, clubs: c } = level(
    [...men("A", 22), ...men("B", 24), ...men("C", 0)],
    "club",
    "starts",
    ["starts", "minutes"],
    new Map([
      ["A", 24],
      ["B", 24],
      ["C", 24],
    ]),
  );
  expect(c).toEqual(["A"]);
  expect([rows[0]!.starts, rows[0]!.minutes, rows[11]!.starts, rows[22]!.starts]).toEqual(["24", "2160", "24", "0"]);
});

test("one man under two spellings is found, and nobody is guessed", () => {
  expect([
    sameMan("Alisson", "Alisson Becker"),
    sameMan("Martin \u00d8degaard", "Martin Odegaard"),
    sameMan("Gabriel Jesus", "Gabriel Martinelli"),
  ]).toEqual([true, true, false]);
  const men: Row[] = [
    { Player: "Alisson", Ast: "" },
    { Player: "Gabriel Jesus", Ast: "1" },
    { Player: "Gabriel Martinelli", Ast: "2" },
  ];
  expect([credit(men, "Alisson Becker", "Ast"), credit(men, "Gabriel", "Ast"), credit(men, "Nobody", "Ast")]).toEqual([
    true,
    false,
    false,
  ]);
  expect(men.map((r) => r.Ast)).toEqual(["1", "1", "2"]);
});

test("odd results are held back with a reason, good ones are not", () => {
  const m = [
    match("1", "2026-12-26", "1-0"),
    match("2", "2026-12-26", "2-0"),
    match("3", "2026-12-26", "1-0"),
    match("4", "2026-12-28", "0-0"),
    match("5", "2026-12-26", "1-0", { half_time_home: "2" }),
  ];
  const g = [goal("1", "H", "Y"), goal("2", "H", "X"), goal("3", "H", "Z")];
  const held = odd(
    tables(m, g),
    () => true,
    {
      other: new Map([
        ["Premier League|H3|A3", "1-1"],
        ["Premier League|H1|A1", "1-0"],
      ]),
    },
    NOW,
  );
  expect(held.map((h) => h.fixture_id)).toEqual(["2", "3", "4", "5"]);
  expect(held[0]!.reason).toContain("list of goals says 1-0");
  expect(held[1]!.reason).toContain("Sources disagree");
});

test("a held match is unplayed everywhere, in the men's totals too", () => {
  const t = hold(
    tables(
      [match("1", "2026-12-26", "1-0"), match("2", "2026-12-26", "2-0")],
      [goal("1", "H", "Y"), goal("2", "H", "X"), goal("2", "H", "X", "own goal")],
    ),
    [{ fixture_id: "2", reason: "" }],
  );
  expect(t.matches[1]).toMatchObject({ status: "scheduled", home_score: "" });
  expect([t.goals.length, t.cards.length, t["match-xg"].length]).toEqual([1, 0, 0]);
  expect(t.squads[0]).toMatchObject({ goals: "3", yellow_cards: "2", red_cards: "0" });
});

test("a postponed match moves to the day after the last result", () => {
  const r = ahead([match("1", "2026-12-26", "1-0"), match("2", "2026-12-21"), match("3", "2026-12-30")]);
  expect(r.map((x) => x.date_uk)).toEqual(["2026-12-26", "2026-12-27", "2026-12-30"]);
});

test("a man under another first name is joined by club and surname, two of one surname are not", () => {
  expect(namesakes(["Bachir Belloumi", "Alisson"], ["Mohamed Belloumi", "Alisson Becker"])).toEqual([
    ["Bachir Belloumi", "Mohamed Belloumi"],
  ]);
  expect(namesakes(["Jo Silva"], ["Al Silva", "Bo Silva"])).toEqual([]);
  expect(namesakes(["Jo Silva", "Ed Silva"], ["Al Silva"])).toEqual([]);
});

test("a table is written so that it reads back the same", () => {
  const rows = [
    { a: 'He said "no", twice', b: "x\ny" },
    { a: "", b: "ø" },
  ];
  expect(fromCsv(toCsv(rows))).toEqual(rows);
});

test("a changed, a new and a lost file of the base are all seen", () => {
  expect(
    changed(
      new Map([
        ["a", "1"],
        ["b", "1"],
        ["c", "1"],
      ]),
      new Map([
        ["a", "1"],
        ["b", "2"],
        ["d", "1"],
      ]),
    ).sort(),
  ).toEqual(["b", "c", "d"]);
});

test("a difference is clear only above the noise of two simulations", () => {
  const n: [number, number] = [1_000_000, 200_000];
  expect([
    clear(0.5, 0.504, n),
    clear(0.5, 0.506, n),
    clear(0.001, 0.0014, n),
    clear(0.00006, 0.00009, n),
    clear(1e-20, 1e-22, n),
    clear(0, 0, n),
  ]).toEqual([false, true, true, false, false, false]);
});

test("a run is skipped only when the forecast knows exactly the results that count", () => {
  expect([
    isSame(["1", "2"], ["2", "1"]),
    isSame(["1"], ["1", "2"]),
    isSame(["1", "2"], ["1"]),
    isSame(undefined, []),
    isSame([], []),
  ]).toEqual([true, false, false, false, true]);
});

test("a live folder does not repeat what is no longer true", async () => {
  for (const v of ["v3.1", "v3.2"]) {
    const old: string[] = (await Bun.file(`${import.meta.dir}/../../data/forecast/${v}/season.json`).json()).limits;
    const now = stillTrue(old, new Set(["2645349"]));
    expect(now.length).toBe(old.length - 2);
    expect(now.filter((x) => /Chelsea|journey/i.test(x))).toEqual([]);
    expect(now).toContain(
      "Southampton start with four points fewer, as published by the club. No other deduction is known to the data.",
    );
    expect(stillTrue(old, new Set()).some((x) => x.includes("Chelsea"))).toBe(true);
  }
});

test("matches logged under another base are told apart", () => {
  const logs = [
    { sha256: "a", base: "v3.1" },
    { sha256: "b", base: "v3.2" },
  ];
  expect(olderBase([{ hash: "b" }], logs, "v3.2")).toEqual([]);
  expect(olderBase([], logs, "v3.2")).toEqual([]);
  expect(olderBase([{ hash: "a" }, { hash: "b" }, { hash: "a" }], logs, "v3.2")).toEqual([
    "2 of the 3 judged matches were logged before kick-off while v3.1 was the base: their record compares live with v3.1, not with v3.2.",
  ]);
});
