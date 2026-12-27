import { expect, test } from "bun:test";
import { sharpness } from "./sharp.ts";

/** Plays pictures for so many seconds. `work` is what the graphics card needs at full sharpness, `held` the pace the browser allows. */
function play(S: ReturnType<typeof sharpness>, seconds: number, work: number, held: number) {
  for (let t = 0; t < seconds * 1000;) {
    const need = Math.max(held, work * (S.dpr / 2) ** 2),
      gap = Math.ceil(need / (1000 / 60) - 1e-6) * (1000 / 60);
    S.frame(gap);
    t += gap;
  }
}
test("a browser held to 30 pictures a second keeps the full sharpness", () => {
  const S = sharpness(2, () => {});
  play(S, 20, 9, 1000 / 30);
  expect(S.dpr).toBe(2);
  expect(S.beat).toBeCloseTo(1000 / 30, 1);
});
test("the blur of the trial lasts less than a second", () => {
  let soft = 0;
  const S = sharpness(2, () => {});
  for (let k = 0; k < 600; k++) {
    S.frame(1000 / 30);
    if (S.dpr < 2) soft++;
  }
  expect(soft / 30).toBeLessThan(1);
});
test("a card that cannot keep up gets fewer pixels until it can", () => {
  const S = sharpness(2, () => {});
  play(S, 6, 24, 1000 / 60);
  expect(S.dpr).toBeLessThan(2);
  expect(24 * (S.dpr / 2) ** 2).toBeLessThanOrEqual(1000 / 60 + 0.01);
});
test("a quick card is left alone", () => {
  let n = 0;
  const S = sharpness(2, () => {
    n++;
  });
  play(S, 30, 8, 1000 / 60);
  expect(S.dpr).toBe(2);
  expect(n).toBe(0);
});
test("held to 30 and still too slow, it gives way", () => {
  const S = sharpness(2, () => {});
  play(S, 5, 9, 1000 / 30);
  play(S, 12, 60, 1000 / 30);
  expect(S.dpr).toBeLessThan(2);
});
test("once the browser is let go, 60 is the measure again", () => {
  const S = sharpness(2, () => {});
  play(S, 5, 9, 1000 / 30);
  play(S, 5, 9, 1000 / 60);
  expect(S.beat).toBeCloseTo(1000 / 60, 1);
  expect(S.dpr).toBe(2);
});
test("a screen that shows one pixel for one stays as it is", () => {
  const S = sharpness(1, () => {});
  play(S, 10, 40, 1000 / 60);
  expect(S.dpr).toBe(1);
});
