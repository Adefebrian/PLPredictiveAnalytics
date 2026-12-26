/**
 * The ball as a real one: 22 cm across, 430 g, hollow. Nothing here knows about
 * football, only about forces.
 *
 * In the air it feels gravity, drag (which drops sharply once the ball is fast,
 * as measured on match balls) and the sideways pull of its own spin. On grass it
 * bounces, skids, then rolls to a stop. Posts, bar, net, boards and stands are
 * solid: whatever is asked of the ball, it cannot pass through them.
 */
export const R = 0.11, STEP = 1 / 120, HALF_X = 52.5, HALF_Z = 34;
/** Position, speed and spin (radians a second about each axis). `net` says it crossed the line into a goal: 1, or -1. */
export type Ball = { x: number; y: number; z: number; vx: number; vy: number; vz: number; wx: number; wy: number; wz: number; net: number };
/** How far a net is pushed out, where, and on which side of the goal. */
export type Push = { goal: 0 | 1; panel: "back" | "roof" | "side"; x: number; y: number; z: number; deep: number };
export type P3 = { x: number; y: number; z: number };

const G = 9.81, MASS = 0.43, AIR = (0.5 * 1.2 * Math.PI * R * R) / MASS;
const GRASS = { bounce: 0.6, grip: 0.5, skid: 0.42, roll: 0.95 }; // a ball let go from 2 m comes back to about 70 cm; one that rolls loses about 1 m/s every second
const POST = 0.06, MOUTH = 3.66, BAR = 2.44, DEPTH = 2, SIDE = 3.72, ROOF = 2.44;
const NET = { stiff: 150, damp: 21 };
const FENCE = { z: 37.6, x: 57.4, high: 1.03 }, STAND = { z: 41.5, x: 61.5, base: 1.1, rise: 0.46 / 0.84 };

export const still = (x: number, z: number, y = R): Ball => ({ x, y, z, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, net: 0 });
/** Spin of a ball that rolls without slipping. */
export const rolling = (b: Ball, share = 1): Ball => { b.wx = (b.vz / R) * share; b.wz = (-b.vx / R) * share; b.wy = 0; return b; };
/** Drag coefficient of a match ball against speed. */
const dragOf = (v: number) => 0.155 + 0.346 / (1 + Math.exp((v - 12.309) / 1.288));

/** Takes the push of a surface: bounce along the normal, friction along the surface, and the spin that friction gives. */
const strike = (b: Ball, nx: number, ny: number, nz: number, bounce: number, grip: number) => {
  const vn = b.vx * nx + b.vy * ny + b.vz * nz; if (vn >= 0) return;
  const jn = -(1 + bounce) * vn; b.vx += jn * nx; b.vy += jn * ny; b.vz += jn * nz;
  const ax = -R * nx, ay = -R * ny, az = -R * nz; // from the middle of the ball to where it touches
  let sx = b.vx + b.wy * az - b.wz * ay, sy = b.vy + b.wz * ax - b.wx * az, sz = b.vz + b.wx * ay - b.wy * ax; const sn = sx * nx + sy * ny + sz * nz; sx -= sn * nx; sy -= sn * ny; sz -= sn * nz;
  const slip = Math.hypot(sx, sy, sz); if (slip < 1e-6) return;
  const j = -Math.min(grip * jn, 0.4 * slip) / slip, fx = sx * j, fy = sy * j, fz = sz * j, k = 1.5 / (R * R); // a hollow ball: 2/3 m r^2
  b.vx += fx; b.vy += fy; b.vz += fz; b.wx += (ay * fz - az * fy) * k; b.wy += (az * fx - ax * fz) * k; b.wz += (ax * fy - ay * fx) * k;
};

/** Everything solid around the pitch. */
const solids = (b: Ball, px: number, py: number, pz: number, dt: number, push: Push | null) => {
  const s = b.x > 0 ? 1 : -1, ax = b.x * s; if (ax < 49) { fences(b); return; }
  const gx = ax - HALF_X, was = px * s - HALF_X, reach = R + POST;
  // frame: two posts and the bar, all round
  if (Math.abs(gx) < 0.5) {
    if (b.y < BAR + 0.2) { const pzed = b.z > 0 ? SIDE : -SIDE, dx = b.x - s * HALF_X, dz = b.z - pzed, d = Math.hypot(dx, dz); if (d < reach && d > 1e-6) { b.x += (dx / d) * (reach - d); b.z += (dz / d) * (reach - d); strike(b, dx / d, 0, dz / d, 0.72, 0.3); } }
    if (Math.abs(b.z) < SIDE) { const dx = b.x - s * HALF_X, dy = b.y - 2.5, d = Math.hypot(dx, dy); if (d < reach && d > 1e-6) { b.x += (dx / d) * (reach - d); b.y += (dy / d) * (reach - d); strike(b, dx / d, dy / d, 0, 0.72, 0.3); } }
  }
  // over the line between the posts: from here on the net holds it
  if (!b.net && was <= 0 && gx > 0) { const u = -was / (gx - was || 1), y = py + (b.y - py) * u, z = pz + (b.z - pz) * u; if (y < BAR && Math.abs(z) < MOUTH) b.net = s; }
  if (b.net === s && gx < 0) b.net = 0;
  /** The net gives, slows the ball and hands a little of it back. `out` points away from the ball. */
  const give = (deep: number, nx: number, ny: number, nz: number, panel: Push["panel"]) => {
    if (deep <= 0) return; const vn = b.vx * nx + b.vy * ny + b.vz * nz, f = Math.max(0, NET.stiff * deep * (vn > 0 ? 1 : 0.12) + NET.damp * vn) * dt; b.vx -= f * nx; b.vy -= f * ny; b.vz -= f * nz;
    const keep = Math.exp(-5 * dt); b.vx *= nx ? 1 : keep; b.vy *= ny ? 1 : keep; b.vz *= nz ? 1 : keep; b.wx *= keep; b.wy *= keep; b.wz *= keep;
    if (push && deep > push.deep) { push.goal = s > 0 ? 1 : 0; push.panel = panel; push.x = b.x; push.y = b.y; push.z = b.z; push.deep = deep; }
  };
  if (b.net === s) { give(gx + R - DEPTH, s, 0, 0, "back"); give(b.y + R - ROOF, 0, 1, 0, "roof"); give(Math.abs(b.z) + R - SIDE, 0, 0, Math.sign(b.z), "side"); }
  else if (gx > R && gx < DEPTH + 0.6 && Math.abs(b.z) < SIDE + 0.6 && b.y < ROOF + 0.6) { // from outside, on the way past
    const back = gx - DEPTH, side = Math.abs(b.z) - SIDE, roof = b.y - ROOF, near = Math.max(back, side, roof);
    if (near < R) { if (near === side) give(R - side, 0, 0, -Math.sign(b.z), "side"); else if (near === roof) give(R - roof, 0, -1, 0, "roof"); else give(R - back, -s, 0, 0, "back"); if (push) push.deep = -Math.abs(push.deep); }
  }
  fences(b);
};
const fences = (b: Ball) => {
  const sx = b.x > 0 ? 1 : -1, sz = b.z > 0 ? 1 : -1, ox = b.x * sx - FENCE.x, oz = b.z * sz - FENCE.z;
  if (b.y < FENCE.high) { if (ox > -R && ox < 0.35) { b.x = sx * (FENCE.x - R); strike(b, -sx, 0, 0, 0.45, 0.4); } if (oz > -R && oz < 0.35) { b.z = sz * (FENCE.z - R); strike(b, 0, 0, -sz, 0.45, 0.4); } }
  // the wall under the first row stops a ball that rolls or skips against it
  if (b.y < STAND.base) { const wx = b.x * sx - STAND.x, wz = b.z * sz - STAND.z; if (wx > -R && wx < 0.4) { b.x = sx * (STAND.x - R); strike(b, -sx, 0, 0, 0.45, 0.4); } if (wz > -R && wz < 0.4) { b.z = sz * (STAND.z - R); strike(b, 0, 0, -sz, 0.45, 0.4); } }
  // rows of people: the ball thuds in and hardly comes back
  for (const [d, nx, nz] of [[b.x * sx - STAND.x, -sx, 0], [b.z * sz - STAND.z, 0, -sz]] as const) { const h = STAND.base + Math.max(0, d) * STAND.rise; if (d > 0 && b.y < h + R) { const l = Math.hypot(1, STAND.rise); b.y = h + R; strike(b, (nx * STAND.rise) / l, 1 / l, (nz * STAND.rise) / l, 0.12, 0.9); const k = 0.9; b.vx *= k; b.vz *= k; } }
};

/** One step of `dt` seconds. `empty`: no goal, boards or stand in the way, for searches that only ask how far a kick carries. */
const advance = (b: Ball, dt: number, push: Push | null, empty = false) => {
  const px = b.x, py = b.y, pz = b.z, v = Math.hypot(b.vx, b.vy, b.vz), low = b.y <= R + 0.002 && Math.abs(b.vy) < 0.45;
  if (v > 1e-4) {
    const d = AIR * dragOf(v) * v; let ax = -d * b.vx, ay = -d * b.vy, az = -d * b.vz; const w = Math.hypot(b.wx, b.wy, b.wz);
    if (!low && w > 0.5) { const S = (R * w) / v, l = (AIR * v * Math.min(0.32, S / (2 * S + 1))) / w; ax += l * (b.wy * b.vz - b.wz * b.vy); ay += l * (b.wz * b.vx - b.wx * b.vz); az += l * (b.wx * b.vy - b.wy * b.vx); }
    b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
  }
  if (low) {
    b.y = R; b.vy = 0; const sx = b.vx + R * b.wz, sz = b.vz - R * b.wx, slip = Math.hypot(sx, sz);
    if (slip > 1e-4) { const j = Math.min(GRASS.skid * G * dt, 0.4 * slip) / slip; b.vx -= sx * j; b.vz -= sz * j; b.wz -= (sx * j * 1.5) / R; b.wx += (sz * j * 1.5) / R; }
    const h = Math.hypot(b.vx, b.vz), k = h > GRASS.roll * dt ? 1 - (GRASS.roll * dt) / h : 0; b.vx *= k; b.vz *= k; b.wx *= k; b.wz *= k; b.wy *= Math.exp(-3 * dt);
  } else { b.vy -= G * dt; const k = Math.exp(-dt / 8); b.wx *= k; b.wy *= k; b.wz *= k; }
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  if (b.y < R) { const under = R - b.y; if (b.vy < -0.45) { strike(b, 0, 1, 0, GRASS.bounce, GRASS.grip); b.y = R + under * GRASS.bounce; } else { b.y = R; b.vy = 0; } }
  if (!empty) solids(b, px, py, pz, dt, push);
};
/** One tick of the shared clock; finer near a goal, where things are thin and the ball is fast. */
export const tick = (b: Ball, push: Push | null = null) => { const n = Math.abs(b.x) > 47 ? 4 : 1; for (let i = 0; i < n; i++) advance(b, STEP / n, push); };
export const fly = (b: Ball, seconds: number): Ball => { for (let n = Math.round(seconds / STEP); n > 0; n--) tick(b); return b; };

/* ---------- finding the kick that does the job ---------- */
export type Kick = { /** Speed along the ground and upwards. */ along: number; up: number; /** Backspin (positive lifts the ball), radians a second. */ back: number };
const launch = (from: P3, dx: number, dz: number, k: Kick, curl = 0): Ball => ({ x: from.x, y: from.y, z: from.z, vx: dx * k.along, vy: k.up, vz: dz * k.along, wx: -dz * k.back, wy: curl, wz: dx * k.back, net: 0 });
/** Flies in an empty field, so a search never bumps into a goal. */
const reach = (y: number, k: Kick, seconds: number) => { const b = launch({ x: 0, y, z: 0 }, 1, 0, k); for (let n = Math.round(seconds / STEP); n > 0; n--) advance(b, STEP, null, true); return b; };
const bisect = (lo: number, hi: number, f: (v: number) => number, n = 18) => { for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; } return (lo + hi) / 2; };

/** A ball played along the grass, struck a little under full roll. */
const along = (v: number): Kick => ({ along: v, up: 0, back: (-v / R) * 0.75 });
/** A ball struck up at an angle, with the backspin such a kick gives. */
const lofted = (v: number, angle: number): Kick => ({ along: v * Math.cos(angle), up: v * Math.sin(angle), back: 14 + 26 * Math.sin(angle) });
/** Angle a player picks for the distance: flat over 20 m, steeper beyond, never a balloon. */
const angleFor = (d: number) => ((13 + Math.min(1, Math.max(0, (d - 18) / 34)) * 17) * Math.PI) / 180;

type Natural = { time: number; speed: number; angle: number };
const cache = new Map<string, Natural>(), ground = { x: 0, y: R, z: 0 };
/** A good pass over this distance, by its own physics: along the grass when near, through the air when far. */
export const natural = (d: number, high = d > 24): Natural => {
  const D = Math.max(3, Math.round(d * 2) / 2), key = `${high}${D}`, had = cache.get(key); if (had) return had; let out: Natural;
  if (!high) { // struck as firmly as in a real match, where it still does 7.6 to 8.8 m/s when the next man gets it
    const go = (v: number) => { const b = launch(ground, 1, 0, along(v)); let n = 0; while (b.x < D && n < 900 && Math.hypot(b.vx, b.vz) > 0.3) { advance(b, STEP, null, true); n++; } return { n, v: b.x < D ? 0 : b.vx }; }, speed = bisect(4, 24, (u) => go(u).v - (7.8 + D * 0.05));
    out = { time: go(speed).n * STEP, speed, angle: 0 };
  } else { // lands a few metres short, and is taken while it still runs
    const angle = angleFor(D); out = { time: 3, speed: 25, angle };
    for (const share of [0.86, 0.9, 0.94, 0.97, 0.99]) {
      const speed = bisect(8, 42, (u) => { const b = launch(ground, 1, 0, lofted(u, angle)); let n = 0; do advance(b, STEP, null, true); while (b.y > R + 0.03 && n++ < 900); return b.x - D * share; }), b = launch(ground, 1, 0, lofted(speed, angle)); let n = 0; while (b.x < D && n < 900 && (n < 60 || Math.hypot(b.vx, b.vy) > 0.4)) { advance(b, STEP, null, true); n++; }
      out = { time: n * STEP, speed, angle }; if (b.x >= D && b.vx > 4) break;
    }
  }
  cache.set(key, out); return out;
};
export const passTime = (d: number, high?: boolean) => natural(d, high).time;

const aim = (from: P3, to: { x: number; z: number }) => { const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1e-6; return { d, dx: dx / d, dz: dz / d }; };
/** A pass that is at `to` after exactly `seconds`. High ones are chosen so the ball is as low as possible when it gets there. */
export const pass = (from: P3, to: { x: number; z: number }, seconds: number, high: boolean): Ball => {
  const a = aim(from, to), y = from.y;
  if (!high) { const v = bisect(1, 34, (u) => reach(y, along(u), seconds).x - a.d); return launch(from, a.dx, a.dz, along(v)); }
  // near the natural kick, so the search never lands on a ball that has already died
  const N = natural(a.d, true), miss = (g: number) => (u: number) => reach(y, lofted(u, g), seconds).x - a.d; let best = Infinity, kick = lofted(N.speed, N.angle);
  for (let k = -5; k <= 5; k++) {
    const g = N.angle + k * 0.03; if (g < 0.12) continue; const f = miss(g), lo = N.speed * 0.8, hi = N.speed * 1.3; if (f(lo) > 0 || f(hi) < 0) continue;
    const c = lofted(bisect(lo, hi, f, 13), g), end = reach(y, c, seconds), cost = Math.abs(end.x - a.d) * 6 + (end.y - R) * 1.6 + Math.abs(end.vy) * 0.03 + Math.abs(k) * 0.1; if (cost < best) { best = cost; kick = c; }
  }
  /* none of those is there on time: then the arc is worked out from the time itself */
  if (best > 3) return direct(from, { x: to.x, y: R, z: to.z }, seconds, 24);
  return launch(from, a.dx, a.dz, kick);
};
/** A ball that is at a point in the air after exactly `seconds`: shots, throws. `curl` bends it, `back` lifts it. */
export const direct = (from: P3, to: P3, seconds: number, back = 0, curl = 0): Ball => {
  let tx = to.x, ty = to.y, tz = to.z, b = still(0, 0); const T = Math.max(STEP, seconds); let vx = (to.x - from.x) / T, vy = (to.y - from.y) / T + (G * T) / 2, vz = (to.z - from.z) / T;
  for (let i = 0; i < 14; i++) {
    const h = Math.hypot(vx, vz) || 1; b = { x: from.x, y: from.y, z: from.z, vx, vy, vz, wx: (-vz / h) * back, wy: curl, wz: (vx / h) * back, net: 0 }; const f = { ...b }; for (let n = Math.round(T / STEP); n > 0; n--) advanceFree(f);
    const ex = tx - f.x, ey = ty - f.y, ez = tz - f.z; if (Math.hypot(ex, ey, ez) < 0.004) break; vx += ex / T; vy += ey / T; vz += ez / T;
  }
  return b;
};
/** Air only, for aiming: no grass, no goal. */
const advanceFree = (b: Ball) => { const v = Math.hypot(b.vx, b.vy, b.vz), d = AIR * dragOf(v) * v, w = Math.hypot(b.wx, b.wy, b.wz); let ax = -d * b.vx, ay = -d * b.vy - G, az = -d * b.vz; if (w > 0.5 && v > 0.1) { const S = (R * w) / v, l = (AIR * v * Math.min(0.32, S / (2 * S + 1))) / w; ax += l * (b.wy * b.vz - b.wz * b.vy); ay += l * (b.wz * b.vx - b.wx * b.vz); az += l * (b.wx * b.vy - b.wy * b.vx); const k = Math.exp(-STEP / 8); b.wx *= k; b.wy *= k; b.wz *= k; } b.vx += ax * STEP; b.vy += ay * STEP; b.vz += az * STEP; b.x += b.vx * STEP; b.y += b.vy * STEP; b.z += b.vz * STEP; };
/** Time a struck shot needs over a distance at a given starting speed. */
export const shotTime = (d: number, speed: number) => { const k = AIR * 0.165; return (Math.exp(k * d) - 1) / (k * speed); };
/** A loose ball: leaves at an angle and rolls until it lies still at `to`. */
export const loose = (from: P3, to: { x: number; z: number }, angle: number): Ball => { const a = aim(from, to), k = (v: number): Kick => (angle ? { along: v * Math.cos(angle), up: v * Math.sin(angle), back: 0 } : along(v)), stop = (v: number) => { const b = launch({ x: 0, y: from.y, z: 0 }, 1, 0, k(v)); for (let n = 0; n < 1500; n++) { advance(b, STEP, null); if (b.y <= R + 0.002 && Math.hypot(b.vx, b.vz) < 0.02 && Math.abs(b.vy) < 0.05) break; } return b.x; }; return launch(from, a.dx, a.dz, k(bisect(0.3, 26, (v) => stop(v) - a.d, 16))); };
/** Seconds until such a ball has all but stopped. */
export const settles = (b: Ball): number => { const c = { ...b }; let n = 0; while (n++ < 1500) { tick(c); if (c.y <= R + 0.002 && Math.hypot(c.vx, c.vz) < 0.4 && Math.abs(c.vy) < 0.1) break; } return n * STEP; };
