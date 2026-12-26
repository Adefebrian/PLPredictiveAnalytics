/**
 * The officials. A referee who runs the diagonal, two assistants who stay level with the last man but one (or the ball),
 * a fourth official, and the review assistant who minds the screen beside the pitch. They follow the match that has been
 * staged; nothing they do changes it. What they signal, and when, comes from the same events as everything else.
 */
import type { Check, Man3, Scene, V2, Act } from "./match.ts";
type P3 = { x: number; y: number; z: number };
export const REF = 0, FAR = 1, NEAR = 2, FOURTH = 3, SCREEN = 4, CREW = 5;
/** Where the review screen stands, and where the referee stands to look at it. */
export const MONITOR = { x: 0, z: -36.55, y: 1.42 }, AT_SCREEN: V2 = { x: 0, z: -35.35 };
/** A judgement is looked at again on the screen; a fact (offside, ball out of play) is only told to the referee. */
export const onScreen = (about: string, reason?: string) => about !== "goal" || reason === "handball" || reason === "foul";
/** Seconds from the stop to the decision. */
export const reviewTime = (from: V2, screen: boolean) => (screen ? 1.6 + Math.hypot(from.x - AT_SCREEN.x, from.z - AT_SCREEN.z) / 5.6 + 3.4 : 5.6);
export type Sign = { who: number; from: number; until: number; kind: "flag" | "card" | "arm" | "ear" | "whistle" | "screen" | "point" | "board"; card?: "yellow" | "red"; to?: V2; /** The names on the board: who leaves, who comes on. */ pair?: { off: string; on: string } };
type Staged = { scenes: Scene[]; acts: Act[]; checks: Check[]; off: Map<number, number>; swaps: { from: number; at: number; seen: boolean; off: string; on: string }[]; total: number; look: (t: number, i: number) => Man3; X: Float32Array; Z: Float32Array };
const HZ = 30, clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), ease = (t: number) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };

export function officials(W: Staged, ballAt: (t: number) => P3) {
  const { scenes, acts, checks, off, total, look } = W, steps = Math.ceil(total * HZ) + 3, dt = 1 / HZ, X = new Float32Array(steps * CREW), Z = new Float32Array(steps * CREW), signs: Sign[] = [];
  const say = (who: number, kind: Sign["kind"], from: number, until: number, more: Partial<Sign> = {}) => { if (until > from) signs.push({ who, kind, from, until, ...more }); };
  /** Jobs that take the referee to a place, or an assistant off his usual line. */
  const jobs: { who: number; from: number; until: number; at: (t: number) => V2; look?: (t: number) => P3; top?: number }[] = [];
  const dirOf = (side: number) => (side ? -1 : 1), helper = (x: number) => (x >= 0 ? FAR : NEAR);

  scenes.forEach((s, k) => {
    const d = dirOf(s.side), ar = helper(d), check = s.check >= 0 ? checks[s.check]! : null, before = check ? check.from : s.end, resume = acts.find((a) => a.recv > s.end && a.by === "still")?.free ?? s.end + 2;
    if (s.foul) {
      const f = s.foul; say(REF, "whistle", s.shot + 0.2, s.shot + 0.95);
      jobs.push({ who: REF, from: s.shot + 0.4, until: check ? check.from + 1 : s.end + 0.4, at: (t) => { const o = look(t, f.offender), v = look(t, f.victim), dx = o.x - v.x, dz = o.z - v.z, l = Math.hypot(dx, dz) || 1; return { x: o.x + (dx / l) * 1.5 - (dz / l) * 0.7, z: o.z + (dz / l) * 1.5 + (dx / l) * 0.7 }; }, look: (t) => { const o = look(t, f.offender); return { x: o.x, y: 1.6, z: o.z }; } });
      if (f.card) say(REF, "card", s.shot + 2.2, Math.max(s.shot + 3.9, Math.min(before, s.end) - 0.5), { card: f.card }); else say(REF, "point", s.shot + 1.2, s.shot + 3, { to: { x: d * 41.5, z: 0 } });
    } else if (s.offside && !s.goal) { say(ar, "flag", s.offside.flag, resume - 0.4, { to: (() => { const p = look(s.offside!.pass, s.offside!.who); return { x: p.x, z: p.z }; })() }); say(REF, "whistle", s.offside.flag + 0.3, s.offside.flag + 0.95); say(REF, "arm", s.offside.flag + 1.2, resume + 0.8); }
    else if (s.goal && !check) { say(REF, "whistle", s.arrives + 0.25, s.arrives + 0.9); say(REF, "point", s.arrives + 1, s.arrives + 2.7, { to: { x: 0, z: 0 } }); say(ar, "flag", 0, 0); }
    if (check?.decision === "goal given" && check.reason === "offside") say(ar, "flag", s.arrives + 0.5, check.until - 0.3);
    if (s.set && s.kind === "penalty") { say(REF, "whistle", s.set.kick - 1.5, s.set.kick - 0.9); jobs.push({ who: REF, from: s.set.from + 0.5, until: s.set.kick + 1.2, at: () => ({ x: d * 42.4, z: 9.4 }), top: 6 }, { who: ar, from: s.set.from, until: s.set.kick + 1, at: () => ({ x: d * 52.9, z: ar === FAR ? -20.6 : 20.6 }), top: 7 }); }
    else if (s.set) {
      const q = acts.find((a) => Math.abs(a.free - s.set!.kick) < 0.02 && a.by === "still"), b = q ? q.b : { x: d * 25, z: 0 }, f = b.z >= 0 ? 1 : -1, corner = s.kind === "corner", direct = s.kind === "direct free kick";
      if (!corner) say(REF, "whistle", s.set.kick - 1.5, s.set.kick - 0.85);
      jobs.push({ who: REF, from: s.set.from + 0.4, until: s.set.kick + 0.8, at: () => (corner ? { x: d * 36.5, z: -f * 8.5 } : direct ? { x: b.x + d * 4.5, z: b.z - f * 9.5 } : { x: Math.min(33, Math.abs(b.x) + 3) * d, z: b.z - f * 13 }), top: 6 });
      if (corner) jobs.push({ who: ar, from: s.set.from, until: s.set.kick + 0.6, at: () => ({ x: d * 52.6, z: ar === FAR ? -34.9 : 34.9 }), top: 7 });
    }
    void k;
  });
  /* the check itself: a hand to the ear, the screen if it is a matter of judgement, the sign for it, then the decision */
  for (const c of checks) {
    const s = scenes[c.scene]!, d = dirOf(c.side), done = c.until, stay = look(c.from, s.star), eye: P3 = { x: MONITOR.x, y: MONITOR.y, z: MONITOR.z };
    if (c.screen) { say(REF, "ear", c.from, c.from + 1.3); say(REF, "screen", c.from + 1.5, c.from + 2.6); jobs.push({ who: REF, from: c.from + 1.3, until: done + 0.2, at: () => AT_SCREEN, look: () => eye, top: 6.4 }, { who: SCREEN, from: c.from, until: done + 0.6, at: () => ({ x: -1.25, z: -36.35 }), look: () => eye }); }
    else { say(REF, "ear", c.from, done - 1.2); jobs.push({ who: REF, from: c.from, until: done + 1.2, at: () => ({ x: stay.x - d * 9, z: stay.z * 0.4 }), top: 3 }); }
    say(REF, "screen", done - 1.05, done);
    const until = done + 2;
    if (c.decision === "red card given") say(REF, "card", done + 0.2, until + 0.2, { card: "red" });
    else if (c.decision === "penalty given") say(REF, "point", done + 0.1, until, { to: { x: d * 41.5, z: 0 } });
    else if (c.decision === "goal given") say(REF, "point", done + 0.1, until, { to: { x: 0, z: 0 } });
    else say(REF, "arm", done + 0.1, until);
  }
  for (const a of acts) if (a.by === "still" && a.who % 11 !== 0 && Math.hypot(a.b.x, a.b.z) < 1) say(REF, "whistle", a.free - 0.9, a.free - 0.35);

  /* the board: one pair of numbers after the other, from the stop in play until the last man is on */
  for (const from of new Set(W.swaps.filter((w) => w.seen).map((w) => w.from))) {
    const l = W.swaps.filter((w) => w.seen && w.from === from), until = l.at(-1)!.at + 0.7, each = (until - from - 0.7) / l.length; jobs.push({ who: FOURTH, from: from - 5, until: until + 1, at: () => ({ x: 3.6, z: -35.5 }), look: () => ({ x: 0, y: 1.6, z: 0 }), top: 2.4 });
    l.forEach((w, k) => say(FOURTH, "board", from + 0.7 + k * each - (k ? 0.001 : 0), from + 0.7 + (k + 1) * each, { pair: { off: w.off, on: w.on } }));
  }

  /* walk them through the match */
  const HOME: V2[] = [{ x: -9, z: 5 }, { x: 14, z: -34.75 }, { x: -14, z: 34.75 }, { x: 6.2, z: -36.3 }, { x: -1.9, z: -36.4 }], p = HOME.map((h) => ({ ...h, vx: 0, vz: 0, ax: 0, az: 0 }));
  let smooth: V2 = { x: 0, z: 0 }; const lineAt = new Float32Array(steps * 2);
  /** Whoever keeps goal for the side that defends there is counted like anyone else: the line is the last man but one. */
  const line = (n: number, end: 1 | -1) => { let a = 0, b = 0; const side = end > 0 ? 11 : 0; for (let i = side; i < side + 11; i++) { const at = off.get(i); if (at !== undefined && n * dt > at) continue; const v = W.X[Math.min(W.X.length / 22 - 1, n) * 22 + i]! * end; if (v > a) { b = a; a = v; } else if (v > b) b = v; } return b; };
  let turn = 0;
  for (let n = 0; n < steps; n++) {
    const t = n * dt, ball = ballAt(t), soon = ballAt(Math.min(total, t + 0.7)); smooth = { x: smooth.x + (soon.x - smooth.x) * (1 - Math.exp(-dt * 1.6)), z: smooth.z + (soon.z - smooth.z) * (1 - Math.exp(-dt * 1.6)) };
    while (turn < acts.length - 1 && acts[turn + 1]!.recv <= t) turn++; const q = acts[turn]!, next = acts[turn + 1];
    for (let i = 0; i < CREW; i++) {
      const me = p[i]!, job = jobs.findLast((j) => j.who === i && t >= j.from && t < j.until); let to: V2, top = 5.6, stiff = 1.1, pull = 3.2;
      if (job) { to = job.at(t); top = job.top ?? 5.2; stiff = 1.6; pull = 4; }
      else if (i === REF) { const lean = clamp(smooth.x / 22, -1, 1), push = acts[turn] && q.who >= 0 ? dirOf(q.who < 11 ? 0 : 1) : 0; to = { x: clamp(smooth.x - push * 7.5, -41, 41), z: clamp(smooth.z * 0.55 + lean * 9, -26, 26) }; }
      else if (i === FAR || i === NEAR) { const end = i === FAR ? 1 : -1, l = Math.max(line(n, end), ball.x * end, 0.4); lineAt[n * 2 + i - 1] = l * end; to = { x: end * clamp(l, 0.4, 52.7), z: HOME[i]!.z }; stiff = 3.4; pull = 6; top = 8; }
      else to = { x: HOME[i]!.x + Math.sin(t * 0.21 + i) * 0.5, z: HOME[i]!.z };
      if ((i === FAR || i === NEAR) && !job) { const flag = signs.find((s) => s.who === i && s.kind === "flag" && t >= s.from && t < s.until); if (flag) { to = { x: me.x, z: me.z }; stiff = 3; } }
      let ax = stiff * stiff * (to.x - me.x) - 2 * stiff * me.vx, az = stiff * stiff * (to.z - me.z) - 2 * stiff * me.vz;
      if (i === REF) { // nobody plays the ball against him, and nobody runs into him
        for (let j = 0; j < 22; j++) { const o = Math.min(W.X.length / 22 - 1, n) * 22 + j, dx = me.x - W.X[o]!, dz = me.z - W.Z[o]!, d = Math.hypot(dx, dz) || 1, room = job ? 1.1 : 2; if (d < room) { ax += (dx / d) * (room - d) * 14; az += (dz / d) * (room - d) * 14; pull = Math.max(pull, 5); } }
        const dx = me.x - ball.x, dz = me.z - ball.z, d = Math.hypot(dx, dz) || 1; if (!job && d < 6) { ax += (dx / d) * (6 - d) * 3; az += (dz / d) * (6 - d) * 3; pull = 5; }
        if (next && q.out !== "none" && t > q.free - 1.3 && t < next.recv) { const lx = next.a.x - q.b.x, lz = next.a.z - q.b.z, l = Math.hypot(lx, lz) || 1, rx = me.x - q.b.x, rz = me.z - q.b.z, u = (rx * lx + rz * lz) / l, w = (rx * -lz + rz * lx) / l; if (u > -1 && u < l + 1 && Math.abs(w) < 1.8) { const f = (1.8 - Math.abs(w)) * 16 * (w >= 0 ? 1 : -1); ax += (-lz / l) * f; az += (lx / l) * f; pull = 6; } }
      }
      const v = Math.hypot(me.vx, me.vz); if (v > top) { ax -= (me.vx / v) * (v - top) * 7; az -= (me.vz / v) * (v - top) * 7; } const a = Math.hypot(ax, az), m = pull * (1 - 0.35 * Math.min(1, v / 8)); if (a > m) { ax *= m / a; az *= m / a; }
      const k = 1 - Math.exp(-dt / 0.09); me.ax += (ax - me.ax) * k; me.az += (az - me.az) * k; me.vx += me.ax * dt; me.vz += me.az * dt; X[n * CREW + i] = me.x; Z[n * CREW + i] = me.z; me.x += me.vx * dt; me.z += me.vz * dt;
      if (i === FAR || i === NEAR) me.z = clamp(Math.abs(me.z), 34.35, 35.2) * (i === FAR ? -1 : 1) * 1; if ((i === FAR || i === NEAR) && job && Math.abs(me.x) > 52.5) me.z = Z[n * CREW + i]! + me.vz * dt;
    }
  }
  signs.sort((a, b) => a.from - b.from);
  const out = Array.from({ length: CREW }, () => ({ x: 0, z: 0, vx: 0, vz: 0, eye: { x: 0, y: 0, z: 0 } as P3, sign: null as Sign | null, /** 0 to 1: how far the arm has come up. */ up: 0 }));
  const read = (t: number, i: number, o: Man3) => { const f = clamp(t * HZ, 1, steps - 3), n = Math.floor(f), u = f - n, c = (n - 1) * CREW + i; const g = (A: Float32Array): [number, number] => { const a = A[c]!, b = A[c + CREW]!, d = A[c + 2 * CREW]!, e = A[c + 3 * CREW]!; return [0.5 * (2 * b + (d - a) * u + (2 * a - 5 * b + 4 * d - e) * u * u + (3 * b - a - 3 * d + e) * u ** 3), 0.5 * HZ * (d - a + 2 * (2 * a - 5 * b + 4 * d - e) * u + 3 * (3 * b - a - 3 * d + e) * u * u)]; }; [o.x, o.vx] = g(X); [o.z, o.vz] = g(Z); };
  /** Everyone in charge at one moment. The list is reused between calls. */
  const at = (t: number) => {
    const ball = ballAt(clamp(t, 0, total)); out.forEach((o, i) => {
      read(t, i, o); const job = jobs.findLast((j) => j.who === i && t >= j.from && t < j.until), far = Math.hypot(o.x - ball.x, o.z - ball.z); o.eye = job?.look && (job.who !== REF || Math.hypot(job.at(t).x - o.x, job.at(t).z - o.z) < 3) ? job.look(t) : far > 1.5 ? { x: ball.x, y: Math.max(1.2, ball.y), z: ball.z } : { x: 0, y: 1.6, z: 0 };
      const s = signs.findLast((q) => q.who === i && t >= q.from - 0.3 && t < q.until + 0.3) ?? null; o.sign = s; o.up = s ? ease((t - s.from + 0.3) / 0.3) * (1 - ease((t - s.until) / 0.3)) : 0; if (s?.to && o.up > 0.2) o.eye = { x: s.to.x, y: 1.4, z: s.to.z };
    }); return out;
  };
  return { at, signs, jobs, lineAt };
}
export type Crew = ReturnType<typeof officials>;
