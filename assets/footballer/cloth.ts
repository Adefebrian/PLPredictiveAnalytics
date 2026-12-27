/**
 * Loose cloth. Ten points on every kit (four round the hem of the shirt, one on
 * each sleeve, two on each leg of the shorts) have weight: they lag when he
 * turns, press against him when he runs into the air and settle when he stops.
 * The graphics card spreads what they do over the cloth above them.
 */
import { turnBy } from "./maths.ts";
import type { Bone } from "./rig.ts";

export const POINTS = 10;
type Spot = {
  bone: number;
  at: number[];
  /** Points away from the body; cloth cannot go through him. */ out: number[];
  /** Swings a second. */ beat: number;
  /** How far it can stray, metres. */ far: number;
};

export function createCloth(bones: Bone[]) {
  const id = (n: string) => bones.findIndex((b) => b.name === n),
    up = (s: string) =>
      bones[id(`${s}_UpperArm`)]!.rp.map((v, i) => v + (bones[id(`${s}_Forearm`)]!.rp[i]! - v) * 0.75);
  const hem = (at: number[], out: number[]): Spot => ({ bone: id("Pelvis"), at, out, beat: 2.7, far: 0.075 }),
    sleeve = (s: string): Spot => ({ bone: id(`${s}_UpperArm`), at: up(s), out: [0, 0, 0], beat: 3.9, far: 0.03 }),
    leg = (s: string, x: number, z: number): Spot => ({
      bone: id(`${s}_Thigh`),
      at: [x, 0.58, z],
      out: [0, 0, Math.sign(z)],
      beat: 3.1,
      far: 0.05,
    });
  const spots: Spot[] = [
    hem([0, 0.96, 0.155], [0, 0, 1]),
    hem([0, 0.97, -0.11], [0, 0, -1]),
    hem([0.17, 0.97, 0.02], [1, 0, 0]),
    hem([-0.17, 0.97, 0.02], [-1, 0, 0]),
    sleeve("L"),
    sleeve("R"),
    leg("L", 0.1, 0.1),
    leg("L", 0.1, -0.07),
    leg("R", -0.1, 0.1),
    leg("R", -0.1, -0.07),
  ];
  const t = new Float64Array(3),
    n = new Float64Array(3),
    u = new Float64Array(3);

  /** The cloth of one man. `out` is his bones as sent to the graphics card; `into` receives ten offsets in metres. */
  return () => {
    const p = new Float64Array(POINTS * 3),
      v = new Float64Array(POINTS * 3),
      was = new Float64Array(POINTS * 3);
    let fresh = true;
    return (
      bone: Float32Array,
      x: number,
      z: number,
      scale: number,
      dt: number,
      snap: boolean,
      into: Float32Array,
      o: number,
    ) => {
      if (dt <= 0 && !snap && !fresh) return;
      const steps = Math.max(1, Math.ceil(dt * 120)),
        h = dt / steps;
      for (let i = 0; i < POINTS; i++) {
        const s = spots[i]!,
          b = s.bone * 8,
          k = i * 3,
          stiff = (s.beat * 2 * Math.PI) ** 2,
          damp = 0.5 * Math.sqrt(stiff);
        turnBy(t, 0, bone as unknown as Float64Array, b, s.at[0]!, s.at[1]!, s.at[2]!);
        turnBy(n, 0, bone as unknown as Float64Array, b, s.out[0]!, s.out[1]!, s.out[2]!);
        turnBy(u, 0, bone as unknown as Float64Array, b, 0, 1, 0);
        const ax = (t[0]! + bone[b + 4]!) * scale + x,
          ay = (t[1]! + bone[b + 5]!) * scale,
          az = (t[2]! + bone[b + 6]!) * scale + z;
        if (snap || fresh || Math.hypot(ax - was[k]!, ay - was[k + 1]!, az - was[k + 2]!) > 0.9) {
          p[k] = ax;
          p[k + 1] = ay;
          p[k + 2] = az;
          v[k] = v[k + 1] = v[k + 2] = 0;
        } else {
          const sx = (ax - was[k]!) / dt,
            sy = (ay - was[k + 1]!) / dt,
            sz = (az - was[k + 2]!) / dt;
          // Upright, the cut of the kit already hangs straight; tipped over, it falls the way gravity goes.
          const gx = u[0]! * 9.8,
            gy = (u[1]! - 1) * 9.8,
            gz = u[2]! * 9.8;
          for (let j = 1; j <= steps; j++) {
            const q = j / steps,
              cx = was[k]! + (ax - was[k]!) * q,
              cy = was[k + 1]! + (ay - was[k + 1]!) * q,
              cz = was[k + 2]! + (az - was[k + 2]!) * q,
              air = 1.35 * Math.hypot(v[k]!, v[k + 1]!, v[k + 2]!);
            v[k]! += (stiff * (cx - p[k]!) - damp * (v[k]! - sx) - air * v[k]! + gx) * h;
            v[k + 1]! += (stiff * (cy - p[k + 1]!) - damp * (v[k + 1]! - sy) - air * v[k + 1]! + gy) * h;
            v[k + 2]! += (stiff * (cz - p[k + 2]!) - damp * (v[k + 2]! - sz) - air * v[k + 2]! + gz) * h;
            p[k]! += v[k]! * h;
            p[k + 1]! += v[k + 1]! * h;
            p[k + 2]! += v[k + 2]! * h;
          }
          let dx = p[k]! - ax,
            dy = p[k + 1]! - ay,
            dz = p[k + 2]! - az;
          const into2 = dx * n[0]! + dy * n[1]! + dz * n[2]!,
            fix = into2 < -0.008 ? -0.008 - into2 : 0;
          dx += n[0]! * fix;
          dy += n[1]! * fix;
          dz += n[2]! * fix;
          const l = Math.hypot(dx, dy, dz),
            soft = l > 1e-6 ? (s.far * Math.tanh(l / s.far)) / l : 1;
          p[k] = ax + dx * soft;
          p[k + 1] = ay + dy * soft;
          p[k + 2] = az + dz * soft;
        }
        was[k] = ax;
        was[k + 1] = ay;
        was[k + 2] = az;
        into[o + i * 4] = p[k]! - ax;
        into[o + i * 4 + 1] = p[k + 1]! - ay;
        into[o + i * 4 + 2] = p[k + 2]! - az;
      }
      fresh = false;
    };
  };
}
