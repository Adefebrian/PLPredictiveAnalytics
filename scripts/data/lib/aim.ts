/**
 * Where in the goal a shot goes, given where it is taken from and with what.
 * Metres, seen by the man shooting: `side` is right of the middle, `far` the distance to the goal line,
 * `u` where the ball crosses the line (right is plus), `v` how high.
 */
export const HALF = 3.66,
  BAR = 2.44,
  YD = 0.9144;
export const ENDS = [
  "left low",
  "centre low",
  "right low",
  "left high",
  "centre high",
  "right high",
  "wide left",
  "wide right",
  "over",
  "blocked",
] as const;
export type Body = "right" | "left" | "head";
export type Placed = {
  m: number;
  p: string;
  far: number;
  side: number;
  body: Body;
  kind: string;
  out: "goal" | "saved" | "off" | "blocked";
  u: number;
  v: number | null;
  end: number;
};
type Raw = {
  m: number;
  p: string;
  x: number;
  y: number;
  ex: number;
  ey: number;
  ez: number | null;
  body: string;
  kind: string;
  out: string;
};

export const read = (list: Raw[]): Placed[] =>
  list.flatMap((r): Placed[] => {
    const far = (120 - r.x) * YD,
      side = (r.y - 40) * YD,
      body: Body = r.body === "Right Foot" ? "right" : r.body === "Left Foot" ? "left" : "head";
    const out =
      r.out === "Goal"
        ? "goal"
        : r.out === "Saved" || r.out === "Saved to Post"
          ? "saved"
          : r.out === "Blocked"
            ? "blocked"
            : "off";
    if (far <= 0.3 || ((out === "goal" || out === "saved") && r.ez === null)) return [];
    // A save is recorded where the keeper stood: carry the line of the shot on to the goal.
    const run = r.ex < 119.5 && r.ex > r.x + 1 && out !== "blocked" ? (120 - r.x) / (r.ex - r.x) : 1,
      on = out === "goal" || out === "saved",
      raw = side + ((r.ey - 40) * YD - side) * run;
    const u = on ? Math.max(-HALF, Math.min(HALF, raw)) : raw,
      v = r.ez === null ? null : on ? Math.min(BAR, r.ez * YD * Math.min(run, 1.6)) : r.ez * YD;
    const end =
      out === "blocked"
        ? 9
        : out === "off"
          ? u < -HALF
            ? 6
            : u > HALF
              ? 7
              : 8
          : (u < -HALF / 3 ? 0 : u > HALF / 3 ? 2 : 1) + (v! > BAR / 2 ? 3 : 0);
    return [{ m: r.m, p: r.p, far, side, body, kind: r.kind, out, u, v, end }];
  });
/** The same shot seen in a mirror: a left foot from the left is a right foot from the right. */
export const mirrored = (s: Placed): Placed => ({
  ...s,
  side: -s.side,
  u: -s.u,
  body: s.body === "right" ? "left" : s.body === "left" ? "right" : "head",
  end: [2, 1, 0, 5, 4, 3, 7, 6, 8, 9][s.end]!,
});
/** How much one recorded shot says about another: near on the pitch, same part of the body. */
export const REACH = 0.16;
export const alike = (far: number, side: number, s: { far: number; side: number }, reach = REACH) => {
  const h = 1.1 + reach * far,
    dx = (s.far - far) / h,
    dy = (s.side - side) / h,
    d = dx * dx + dy * dy;
  return d > 9 ? 0 : Math.exp(-d / 2);
};
