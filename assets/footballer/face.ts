/** What a face does by itself: it blinks, looks at the ball, breathes harder the more he runs, and lights up at a goal. */
import { at, turnBy } from "./maths.ts";
import type { Input } from "./rig.ts";

/** One man's face. Writes two texels: blink, look left-right, look up-down, mouth; then brow, smile, effort, unused. */
export const createFace = (seed: number, headBone: number) => {
  let a = (seed * 48271) % 2147483647,
    next = 1,
    shut = 9,
    hold = 0,
    ox = 0,
    oy = 0,
    yaw = 0,
    pitch = 0,
    effort = 0.35,
    breath = 0,
    mouth = 0,
    brow = 0,
    smile = 0;
  const rnd = () => (a = (a * 48271) % 2147483647) / 2147483647,
    q = new Float64Array(4),
    d = new Float64Array(3);
  next = rnd() * 3;
  return (p: Input, s: { out: Float32Array; head: Float32Array; speed: number }, into: Float32Array, o: number) => {
    const dt = p.dt,
      k = (rate: number) => (p.snap ? 1 : 1 - Math.exp(-dt * rate)),
      h = headBone * 8;
    // Eyes jump from point to point and rest there; they do not glide.
    hold -= dt;
    if (hold < 0) {
      hold = 0.35 + rnd() * 1.1;
      ox = (rnd() - 0.5) * 0.16;
      oy = (rnd() - 0.5) * 0.08;
      if (rnd() < 0.25) next = Math.min(next, 0.05);
    }
    q[0] = -s.out[h]!;
    q[1] = -s.out[h + 1]!;
    q[2] = -s.out[h + 2]!;
    q[3] = s.out[h + 3]!;
    turnBy(d, 0, q, 0, p.ball.x - s.head[0]!, (p.ball.y ?? 0.1) - s.head[1]! - 0.06, p.ball.z - s.head[2]!);
    const seen = d[2]! > 0,
      ty = seen ? at(Math.atan2(d[0]!, d[2]!) + ox, -0.52, 0.52) : ox * 2,
      tp = seen ? at(-Math.atan2(d[1]!, Math.hypot(d[0]!, d[2]!)) + oy, -0.26, 0.3) : oy;
    yaw += (ty - yaw) * k(38);
    pitch += (tp - pitch) * k(38);
    next -= dt;
    if (next < 0) {
      next = 1.6 + rnd() * 3.6;
      shut = 0;
    }
    shut += dt;
    const lid = shut < 0.07 ? shut / 0.07 : shut < 0.2 ? 1 - (shut - 0.07) / 0.13 : 0;
    effort += (at(s.speed / 7, 0.15, 1) - effort) * k(s.speed / 7 > effort ? 0.25 : 0.07);
    breath += dt * (1.5 + effort * 2.6);
    const joy = p.cheer ?? 0,
      strain = p.kick && Math.abs(p.kick.until) < 0.3 ? 1 : p.dive ? 1 : 0,
      hurt = p.fall && p.fall.t < 2.4 ? 1 : 0,
      pant = effort * (0.45 + 0.3 * Math.sin(breath * 2)),
      call = joy * (0.75 + 0.25 * Math.sin(breath * 3.1));
    mouth += (Math.max(pant, call * 1.5, strain * 0.7, hurt * 0.9) - mouth) * k(14);
    brow += (joy * 0.9 - Math.max(strain, hurt) * 0.9 - effort * 0.15 - brow) * k(10);
    smile += (Math.max(joy, strain * 0.5, hurt * 0.7) - smile) * k(9);
    into[o] = Math.max(lid, hurt * 0.55, strain * 0.25);
    into[o + 1] = yaw;
    into[o + 2] = pitch;
    into[o + 3] = mouth;
    into[o + 4] = brow;
    into[o + 5] = smile;
    into[o + 6] = effort;
  };
};
