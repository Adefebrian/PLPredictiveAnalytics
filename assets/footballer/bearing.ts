/**
 * How a footballer carries himself, by his place in the side and what he is doing at that moment.
 *
 * Two things are measured on real players (data/manner.json, scripts/data/manner.ts) and kept here:
 *  - how far the hips stay open toward the ball while he moves another way, by speed;
 *  - how much lower, wider, further forward and more bent in the arms he is than the recordings
 *    the movement is made of. scripts/checks/manner.ts fits and checks these.
 */
import table from "./bearing.json";

/** Metres the hips are lower, metres each boot is further out, radians the trunk is further forward, the arms further from it, the elbows more bent. */
export type Bearing = [low: number, wide: number, lean: number, arms: number, elbow: number];
export type Job = "keep" | "carry" | "press" | "defend" | "support";
const BANDS = [0.2, 1.65, 3.4, 5.8], TABLE = table as unknown as Record<string, (Bearing | null)[]>, NONE: Bearing = [0, 0, 0, 0, 0];

/** The corrections for a man in this place doing this job at this speed. A place that was hardly seen in a job takes what all places do in it. */
export function bearing(job: string, place: string, v: number, into: Bearing): Bearing {
  let k = 0; while (k < BANDS.length - 2 && v > BANDS[k + 1]!) k++;
  const u = Math.min(1, Math.max(0, (v - BANDS[k]!) / (BANDS[k + 1]! - BANDS[k]!))), at = (b: number) => TABLE[`${job} ${place}`]?.[b] ?? TABLE[job]?.[b] ?? NONE, a = at(k), b = at(k + 1);
  for (let i = 0; i < 5; i++) into[i] = a[i]! * (1 - u) + b[i]! * u; return into;
}

/** Degrees between the way he runs and the way his hips face, turned toward the ball: rows by speed, columns by the angle between run and ball. */
const SPEED = [0.6, 1.2, 2.05, 3, 4, 5.2, 7], ANGLE = [0, 15, 45, 75, 105, 135, 165, 180];
const OPEN: Record<string, number[][]> = {
  keep: [[0, 12, 42, 72, 103, 134, 163, 178], [0, 5, 29, 57, 98, 131, 150, 165], [0, 9, 24, 56, 84, 117, 139, 150], [0, 9, 19, 26, 56, 101, 119, 125], [0, 6, 12, 14, 28, 45, 55, 55], [0, 4, 8, 10, 17, 25, 28, 28], [0, 3, 5, 8, 12, 15, 15, 15]],
  back: [[0, 10, 35, 60, 90, 128, 160, 178], [0, 6, 15, 29, 49, 105, 144, 160], [0, 6, 11, 24, 48, 85, 111, 120], [0, 5, 9, 18, 39, 55, 79, 85], [0, 4, 9, 15, 25, 38, 40, 40], [0, 3, 5, 12, 23, 31, 28, 26], [0, 2, 4, 10, 13, 16, 16, 16]],
  press: [[0, 12, 42, 72, 103, 134, 163, 178], [0, 11, 30, 58, 85, 118, 145, 160], [0, 8, 26, 40, 64, 100, 132, 145], [0, 7, 15, 25, 46, 70, 85, 90], [0, 3, 8, 12, 25, 38, 40, 40], [0, 2, 6, 15, 21, 28, 28, 28], [0, 2, 3, 8, 12, 15, 15, 15]],
  other: [[0, 10, 33, 56, 88, 126, 158, 178], [0, 4, 13, 23, 52, 99, 116, 125], [0, 4, 10, 19, 36, 84, 93, 95], [0, 2, 7, 13, 24, 50, 51, 50], [0, 3, 5, 10, 18, 27, 28, 28], [0, 2, 4, 8, 15, 20, 20, 19], [0, 1, 3, 5, 11, 14, 14, 14]],
};
/** Radians the hips are turned from the run toward the ball, `off` radians to the side of it. */
export function openTo(kind: string, v: number, off: number): number {
  const T = OPEN[kind] ?? OPEN.other!, d = Math.min(180, Math.abs(off) * 57.29578); let r = 0, c = 0; while (r < SPEED.length - 2 && v > SPEED[r + 1]!) r++; while (c < ANGLE.length - 2 && d > ANGLE[c + 1]!) c++;
  const a = Math.min(1, Math.max(0, (v - SPEED[r]!) / (SPEED[r + 1]! - SPEED[r]!))), b = (d - ANGLE[c]!) / (ANGLE[c + 1]! - ANGLE[c]!), row = (q: number[]) => q[c]! * (1 - b) + q[c + 1]! * b;
  return ((row(T[r]!) * (1 - a) + row(T[r + 1]!) * a) / 57.29578) * Math.sign(off || 1);
}
/** Which row of hip angles belongs to a job. */
export const stanceOf = (job: Job, place: string) => (job === "keep" ? "keep" : job === "press" ? "press" : job === "defend" && (place === "CB" || place === "FB") ? "back" : "other");
/** The nine lines a place in the formation belongs to. */
export const PLACE: Record<string, string> = { GK: "GK", RCB: "CB", LCB: "CB", CB: "CB", RB: "FB", LB: "FB", RWB: "FB", LWB: "FB", DM: "DM", LDM: "DM", RDM: "DM", CM: "CM", LCM: "CM", RCM: "CM", LM: "CM", RM: "CM", AM: "AM", LAM: "AM", RAM: "AM", LW: "W", RW: "W", LF: "W", RF: "W", CF: "CF", ST: "CF", LCF: "CF", RCF: "CF" };
