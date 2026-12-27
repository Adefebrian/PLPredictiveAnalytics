import { expect, test } from "bun:test";
import { type Ready, setsOf, taken } from "./standin.ts";

const ids = Array.from({ length: 490 }, (_, i) => String(2645300 + i * 3)),
  drawings = (n: number): Ready[] =>
    Array.from({ length: n }, (_, sample) => ({ sample, home: sample, away: 0, goals: [] }));
const season = (n: number, j: number) => ids.map((id) => taken(drawings(n), id, j, n)!.sample),
  same = (a: number[], b: number[]) => a.filter((x, i) => x === b[i]).length / a.length;

test("the first example seasons, one per drawing, share no match", () => {
  for (const n of [2, 3])
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) expect(same(season(n, a), season(n, b))).toBe(0);
});
test("no two of six seasons are twins: they share about as many matches as chance gives", () => {
  for (const n of [2, 3])
    for (let a = 0; a < 6; a++)
      for (let b = Math.max(n, a + 1); b < 6; b++)
        expect(Math.abs(same(season(n, a), season(n, b)) - 1 / n)).toBeLessThan(0.1);
});
test("a match nobody has played out has no drawing to take, and most matches decide how many there are", () => {
  expect(taken([], "1", 0, 2)).toBeUndefined();
  expect(setsOf([drawings(2), drawings(2), drawings(1)])).toBe(2);
  expect(setsOf([])).toBe(0);
});
