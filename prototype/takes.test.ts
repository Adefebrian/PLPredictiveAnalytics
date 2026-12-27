import { expect, test } from "bun:test";
import { base } from "./forecast.ts";
import { carried, takesOf } from "./takes.ts";
import { worksOf } from "../docs/design/night/ready.ts";

const { F } = await base(),
  [file, reports, timelines] = await Promise.all([F.takeons(), F.reports(), F.timelines()]),
  ids = reports.slice(0, 40).map((r) => r.fixture_id);
const drawing = (id: string, k: number) => {
  const t = timelines.filter((x) => x.fixture_id === id)[k]!,
    seed = Number(id) + k * 7919,
    lineups = t.lineups!;
  return {
    file,
    id,
    first: k === 0,
    seed,
    lineups,
    report: reports.find((r) => r.fixture_id === id)!,
    works: worksOf(lineups, seed),
  };
};

test("the first stored drawing gets the numbers of the file", () => {
  for (const id of ids) {
    const o = drawing(id, 0),
      want = (["home", "away"] as const).flatMap((s, side) =>
        Object.entries(file.matches[id]![s])
          .filter(([, v]) => v.tried)
          .map(([player, v]) => ({ side, player, tried: v.tried, won: v.won })),
      );
    expect(takesOf(o) as unknown[]).toEqual(want);
  }
});
test("in any other drawing only men on the pitch try, and no more fail than the other side wins tackles", () => {
  for (const id of ids)
    for (const k of [1, 2]) {
      const o = drawing(id, k),
        all = takesOf(o);
      expect(all.length).toBeGreaterThan(0);
      expect(takesOf(o)).toEqual(all);
      for (const [side, s] of (["home", "away"] as const).entries()) {
        const mine = all.filter((q) => q.side === side),
          on = new Set(o.lineups[s].map((p) => p.player));
        expect(mine.filter((q) => !on.has(q.player))).toEqual([]);
        expect(mine.reduce((n, q) => n + q.tried - q.won, 0)).toBeLessThanOrEqual(
          o.works.filter((w) => w.side !== side && w.kind === "tackle").length,
        );
      }
    }
});
test("a side that wins no tackle leaves few tries that fail, and nothing breaks", () => {
  const o = drawing(ids[0]!, 1),
    all = takesOf({ ...o, works: [] });
  expect(all.reduce((n, q) => n + q.tried - q.won, 0)).toBeLessThan(8);
});
test("figures carried over to the same minutes stay the same, and half the minutes give half the tries", () => {
  const some = reports.slice(0, 40),
    same = carried(file, some, some),
    less = carried(
      file,
      some,
      some.map((r) => ({
        ...r,
        home: {
          ...r.home,
          players: r.home.players.map((p) => ({ ...p, minutes: { ...p.minutes!, mean: p.minutes!.mean / 2 } })),
        },
      })),
    );
  for (const r of some)
    for (const p of r.home.players) {
      const q = file.matches[r.fixture_id]!.home[p.player]!,
        a = same.matches[r.fixture_id]!.home[p.player],
        b = less.matches[r.fixture_id]!.home[p.player];
      if (!a || !b) continue;
      expect(Math.abs(a.mean - q.mean)).toBeLessThan(0.001);
      expect(Math.abs(a.any - q.any)).toBeLessThan(0.002);
      expect(b.mean).toBeCloseTo(a.mean / 2, 6);
      if (q.mean > 0.5) expect([a.low, a.high]).toEqual([q.low, q.high]);
    }
});
