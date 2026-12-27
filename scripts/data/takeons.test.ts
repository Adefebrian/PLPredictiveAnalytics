// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/** bun test scripts/data/takeons.test.ts : the arithmetic, and that both files fit the published forecast. */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { atPercentile, bell, dice, midRank, nb, range80 } from "./lib/takeons.ts";
import { drawn, rates, spread, type On } from "./takeons.ts";
import { styles, type Known } from "./styles.ts";
const ROOT = join(import.meta.dir, "../.."),
  json = async (p: string) => (await Bun.file(join(ROOT, p)).json()) as any;

describe("arithmetic", () => {
  test("chances sum to one and keep their mean", () => {
    for (const [mu, size] of [
      [0.02, 1],
      [2.4, 1.6],
      [6.3, 5.2],
    ] as const) {
      const p = nb(mu, size);
      expect(p.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 4);
      expect(p.reduce((s, v, n) => s + v * n, 0)).toBeCloseTo(mu, 2);
    }
  });
  test("men level with each other share the middle rank, and nobody who tried nothing is given a try", () => {
    expect(midRank([0, 0, 1, 2])).toEqual([25, 25, 62.5, 87.5]);
    const real = [0, 0, 1, 2];
    expect(midRank(real).map((p) => atPercentile(real, p))).toEqual(real);
  });
  test("the bell curve", () => {
    expect(bell(0.5)).toBeCloseTo(0, 9);
    expect(bell(0.975)).toBeCloseTo(1.95996, 4);
    expect(bell(0.01)).toBeCloseTo(-2.32635, 4);
  });
  test("the range holds at least 80%", () => {
    for (const mu of [0.1, 1, 3, 6]) {
      const p = nb(mu, 3),
        [lo, hi] = range80(p);
      expect(p.slice(lo, hi + 1).reduce((s, v) => s + v, 0)).toBeGreaterThanOrEqual(0.8 - 1e-9);
    }
  });
  test("minutes: the mean is the rate times the expected minutes", () => {
    const x = spread({ mean: 45, p05: 10, p25: 30, p50: 45, p75: 60, p95: 90 }, 4, 3);
    expect(x.mean).toBeCloseTo(2, 9);
    expect(x.p.reduce((s, v, n) => s + v * n, 0)).toBeCloseTo(2, 1);
  });
});
describe("one drawn match", () => {
  const men: On[] = Array.from({ length: 11 }, (_, i) => ({
    player: String(i),
    minutes: i === 10 ? 0 : 90,
    rate: 2,
    size: 3,
    success: 0.55,
  }));
  test("failed tries never pass the tackles of the other side, even when it won none", () => {
    for (let t = 0; t < 14; t++)
      for (let s = 0; s < 40; s++) {
        const d = drawn(men, t, dice(s * 100 + t));
        expect(d.lines.reduce((n, l) => n + l.tried - l.won, 0)).toBeLessThanOrEqual(t);
        expect(d.lines[10]!.tried).toBe(0);
      }
  });
  test("the same seed gives the same match", () => {
    expect(drawn(men, 6, dice(11))).toEqual(drawn(men, 6, dice(11)));
  });
});
describe("a man's own numbers", () => {
  const fit = {
    use: { k: { Forward: 3 }, r: { Forward: 5 }, r0: { Forward: 3 }, spread: {} },
    styles: {
      half: Object.fromEntries(
        ["take", "lay", "aerial", "cross", "long", "through", "box", "air", "tackle", "high"].map((k) => [
          k,
          { corr: 0.7, matches: 5 },
        ]),
      ),
      roles: { CF: { take: 2, won: 1 }, Forward: { take: 3, won: 2 } },
    },
    past: { k: { sb: 50, wy: 50 } },
  } as any;
  const man = (player: string, n90: number, tried: number, pct: number): Known => ({
    player,
    club: "a",
    clubs: ["a", "b"],
    position: "Forward",
    place: "CF",
    n90,
    tried,
    won: tried / 2,
    pct: Object.fromEntries(
      [
        "totalLayoffs",
        "aerialDuels",
        "totalCross",
        "totalLongBalls",
        "totalThroughBall",
        "totalTouchesInOppositionBox",
        "aerialDuelsWon",
        "totalTackles",
        "possWonAtt3rd",
      ].map((k) => [k, pct]),
    ),
  });
  test("more minutes pull him less, and an unknown man is the usual one", () => {
    const of = (n90: number) => rates(fit, [man("x", n90, 6, 50)], new Map([["a|x", "CF"]]));
    expect(of(3)("a", "x", "Forward").rate).toBeCloseTo(4, 9);
    expect(of(15)("a", "x", "Forward").rate).toBeGreaterThan(5);
    expect(of(15)("b", "x", "Forward").own).toBe(true);
    expect(of(15)("a", "y", "Forward").rate).toBe(3);
  });
  test("styles stay within two and follow the percentile", () => {
    const L = Array.from({ length: 21 }, (_, i) => man("m" + i, 16, i / 4, (i + 0.5) * (100 / 21))),
      s = styles(L, fit);
    for (const m of Object.values(s)) for (const v of Object.values(m)) expect(Math.abs(v)).toBeLessThanOrEqual(2);
    expect(s.m20!.cross!).toBeGreaterThan(s.m10!.cross!);
    expect(s.m0!.take!).toBeLessThan(0);
  });
});
describe("the files fit the published forecast", async () => {
  const [T, S, reports, timelines, players] = await Promise.all(
      [
        "data/takeons.json",
        "data/styles.json",
        "data/forecast/published/reports.json",
        "data/forecast/published/timelines.json",
        "data/forecast/published/players.json",
      ].map(json),
    ),
    film = new Map<string, any>();
  for (const t of timelines) if (!film.has(t.fixture_id)) film.set(t.fixture_id, t);
  test("every match and every man, nothing impossible", () => {
    expect(Object.keys(T.matches).length).toBe(reports.length);
    for (const r of reports)
      for (const [s, o] of [
        ["home", "away"],
        ["away", "home"],
      ] as const) {
        const m = T.matches[r.fixture_id][s],
          t = film.get(r.fixture_id),
          on = new Set(t.lineups[s].filter((l: any) => (l.off ?? 90) > (l.on ?? 0)).map((l: any) => l.player));
        let failed = 0;
        if (Object.keys(m).join() !== r[s].players.map((p: any) => p.player).join())
          throw new Error(`names differ in ${r.fixture_id}`);
        for (const [n, l] of Object.entries<any>(m)) {
          failed += l.tried - l.won;
          if (!(
            l.any > 0 &&
            l.any < 1 &&
            l.mean > 0 &&
            l.low <= l.high &&
            l.won >= 0 &&
            l.won <= l.tried &&
            l.success > 0 &&
            l.success < 1
          ))
            throw new Error(`${n} in ${r.fixture_id}`);
          if (l.tried && !on.has(n)) throw new Error(`${n} was not on in ${r.fixture_id}`);
        }
        expect(failed).toBeLessThanOrEqual(t.lineups[o].reduce((n: number, l: any) => n + (l.tackles_won ?? 0), 0));
      }
  });
  test("styles name only men the forecast knows", () => {
    const names = new Set(players.map((p: any) => p.player));
    for (const [n, v] of Object.entries<any>(S.men)) {
      expect(names.has(n)).toBe(true);
      for (const x of Object.values<number>(v)) expect(Number.isFinite(x) && Math.abs(x) <= 2).toBe(true);
    }
  });
});
