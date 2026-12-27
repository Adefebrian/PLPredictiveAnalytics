/**
 * How each man carries himself at a moment: the job he is doing, and when he looks round him.
 *
 * A striker, a winger, a centre half and a keeper do not stand, turn or look alike. The jobs, the
 * stance that goes with each and the number of looks a minute are measured on real players
 * (data/manner.json); assets/footballer/bearing.ts holds what the body does with them.
 */
import { PLACE, type Job } from "../../../assets/footballer/bearing.ts";
import type { Man3, Moment, stageMatch } from "./match.ts";

type Match = ReturnType<typeof stageMatch>;
export type Manner = {
  manner: { job: Job; place: string; band: string };
  glance: { to: number; w: number } | undefined;
};
/** Looks away from the ball a minute, moving slowly and fast, by job and place. */
const LOOKS: Record<string, [number, number]> = {
  keep: [13, 20],
  carry: [24, 23],
  press: [12, 18],
  "defend CB": [15, 29],
  "defend FB": [15, 21],
  "defend DM": [14, 22],
  "defend CM": [15, 31],
  "defend AM": [11, 12],
  "defend W": [14, 20],
  "defend CF": [12, 19],
  "support CB": [12, 20],
  "support FB": [14, 26],
  "support DM": [22, 27],
  "support CM": [18, 26],
  "support AM": [19, 23],
  "support W": [16, 32],
  "support CF": [15, 36],
};
const ease = (t: number) => {
    const u = Math.min(1, Math.max(0, t));
    return u * u * (3 - 2 * u);
  },
  wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The same number for the same man and the same second, wherever the page starts. */
const lot = (a: number, b: number, c: number) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const SLOT = 1.05;

export function createManner(M: Match) {
  const gets = Array.from({ length: 22 }, (_, i) => M.acts.filter((a) => a.who === i).map((a) => a.recv)),
    chosen = Array.from({ length: 22 }, () => ({ n: -1, off: 0 })),
    jobs = Array.from({ length: 22 }, () => ({ job: "support" as Job, since: -9 }));
  let has = 0;
  return (i: number, time: number, now: Moment, p: Man3, busy: boolean): Manner => {
    const side = i < 11 ? 0 : 1,
      place = PLACE[M.roleAt(i, time)] ?? "CM",
      v = Math.hypot(p.vx, p.vz),
      h = now.holder;
    if (h >= 0) has = h < 11 ? 0 : 1;
    const away = Math.hypot(now.ball.x - p.x, now.ball.z - p.z);
    let job: Job = "support";
    if (i % 11 === 0) job = "keep";
    else if (i === h) job = "carry";
    else if (side !== has) {
      const c = h >= 0 ? now.men[h]! : now.ball,
        d = Math.hypot(p.x - c.x, p.z - c.z);
      job = "defend";
      if (d < 5.5) {
        job = "press";
        for (let k = side * 11 + 1; k < side * 11 + 11; k++)
          if (k !== i && Math.hypot(now.men[k]!.x - c.x, now.men[k]!.z - c.z) < d - 0.3) {
            job = "defend";
            break;
          }
      }
    }
    const J = jobs[i]!;
    if (job !== J.job && (Math.abs(time - J.since) > 0.35 || job === "carry")) {
      J.job = job;
      J.since = time;
    }
    job = J.job; // nobody changes his mind every picture
    const band = job === "keep" ? `keep ${away < 20 ? "a" : away < 35 ? "b" : away < 55 ? "c" : "d"}` : job;

    /* A look round: more of them while he waits for a ball that is on its way to him. */
    let glance: Manner["glance"];
    const n = Math.floor(time / SLOT),
      C = chosen[i]!;
    if (!busy && now.ballSeen)
      for (const k of [n, n - 1]) {
        const from = (k + lot(i, k, 1) * 0.5) * SLOT,
          u = time - from;
        if (u < 0) continue;
        const hold = 0.16 + 0.34 * lot(i, k, 2) ** 2.4,
          w = ease(u / 0.13) * (1 - ease((u - 0.13 - hold) / 0.15));
        if (w <= 0) continue;
        const rate = (LOOKS[`${job} ${place}`] ?? LOOKS[job] ?? [14, 20])[v < 2 ? 0 : 1],
          soon = gets[i]!.some((r) => r - time > 0.35 && r - time < 2.6);
        if (lot(i, k, 3) > (soon ? 0.62 : (rate * SLOT) / 60) || (away < 3.5 && i !== h && !soon)) continue;
        const ball = Math.atan2(now.ball.x - p.x, now.ball.z - p.z);
        if (C.n !== k) {
          // over the shoulder toward where he runs or means to go
          const goal = Math.atan2((side ? -1 : 1) * 52.5 - p.x, -p.z),
            way = v > 1.2 && lot(i, k, 4) < 0.7 ? Math.atan2(p.vx, p.vz) : goal,
            d = wrap(way - ball),
            far = 0.95 + 0.75 * lot(i, k, 5);
          C.n = k;
          C.off = Math.abs(d) > 0.5 ? Math.sign(d) * Math.min(Math.abs(d), far) : (lot(i, k, 6) < 0.5 ? -1 : 1) * far;
        }
        glance = { to: ball + C.off, w };
        break;
      }
    return { manner: { job, place, band }, glance };
  };
}
