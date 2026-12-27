/**
 * What each man is told to do with his body at a moment: strike, trap, touch, leap, dive, fall, hold.
 * No drawing in here, so a check can look at exactly the bodies the page shows.
 */
import type {
  Fall,
  Flinch,
  Grip,
  Guard,
  Kick,
  Leap,
  Round,
  Saving,
  Stand,
  Sway,
  Touch,
} from "../../../assets/footballer/rig.ts";
import { PLACE } from "../../../assets/footballer/bearing.ts";
import { createManner, type Manner } from "./manner.ts";
import type { Man3, Moment, stageMatch } from "./match.ts";
import { sidesOf, type Trick } from "./takeon.ts";

type Match = ReturnType<typeof stageMatch>;
const turnTo = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};
/** Height of a standing jump, `t` seconds after his boots leave the grass: he dips, flies by gravity alone and gives a little on landing. */
const hop = (t: number, top: number) => {
  const v = Math.sqrt(2 * 9.81 * top),
    T = (2 * v) / 9.81;
  return t < -0.24
    ? 0
    : t < 0
      ? -0.09 * Math.sin((Math.PI * (t + 0.24)) / 0.24)
      : t < T
        ? v * t - 4.905 * t * t
        : t < T + 0.28
          ? -0.06 * Math.sin((Math.PI * (t - T)) / 0.28)
          : 0;
};
export type Order = {
  kick?: Kick | undefined;
  touch?: Touch | undefined;
  save?: Saving | undefined;
  fall?: Fall | undefined;
  leap?: Leap | undefined;
  grip?: Grip | undefined;
  guard?: Guard | undefined;
  stand?: Stand | undefined;
  sway?: Sway | undefined;
  round?: Round | undefined;
  flinch?: Flinch | undefined;
  /** On his toes for the ball, 0 to 1. */ ready: number;
  /** A keeper set for the shot, 0 to 1. */ brace?: number | undefined;
  cheer: number;
} & Partial<Manner>;

const swell = (t: number, w: number) => Math.exp(-((t / w) ** 2));
/** How far the trunk goes the wrong way first, and then with the ball, for each way of going past a man. */
const SELL: Record<Trick, readonly [number, number]> = {
  feint: [1, 0.75],
  cut: [0.45, 1],
  step: [0.85, 0.7],
  push: [0.4, 0.45],
};
/** Degrees between the hips of a man who gets the ball and the way to the other goal, at the touch and once he has it under control, by place: free, and with a man within about two metres (scripts/checks/turns.ts holds the real ones). */
const OPEN: Record<string, readonly [number, number]> = {
    CB: [30, 46],
    FB: [62, 46],
    DM: [74, 44],
    CM: [52, 32],
    AM: [82, 42],
    W: [78, 56],
    CF: [58, 50],
  },
  SHUT: Record<string, readonly [number, number]> = {
    CB: [60, 60],
    FB: [92, 78],
    DM: [118, 88],
    CM: [80, 60],
    AM: [118, 90],
    W: [98, 88],
    CF: [121, 90],
  };
export function createOrders(M: Match) {
  /** How near the nearest opponent is as each spell begins. */
  const pressed = new Map<number, number>(),
    nearest = (k: number) => {
      let d = pressed.get(k);
      if (d === undefined) {
        const a = M.acts[k]!,
          me = M.look(a.recv, a.who);
        d = 99;
        for (let j = 0; j < 22; j++)
          if (j < 11 !== a.who < 11 && !M.sentOff(j, a.recv)) {
            const q = M.look(a.recv, j);
            d = Math.min(d, Math.hypot(q.x - me.x, q.z - me.z));
          }
        pressed.set(k, d);
      }
      return d;
    };
  /** Where a man is taken on: he who does it, and the other one. */
  const pasts = [...M.pasts.values()].filter((d) => d.foe >= 0).sort((a, b) => a.at - b.at);
  /** Each man's spells on the ball, with whoever gets it next. */
  const spells = Array.from({ length: 22 }, (_, i) =>
    M.acts.flatMap((a, k) =>
      a.who === i
        ? [
            {
              a,
              k,
              before: M.acts[k - 1],
              next: M.acts[k + 1],
              shot: a.out === "shot" ? M.scenes.find((s) => s.shot === a.free) : undefined,
            },
          ]
        : [],
    ),
  );
  const taps = Array.from({ length: 22 }, (_, i) => M.taps.filter((q) => q.who === i));
  /* One leg at a time: a man who has just put a leg out, or is about to play the ball, does not put out another before he stands again. */
  const stabs = Array.from({ length: 22 }, (_, i) => {
    const own = M.acts.filter((a) => a.who === i).flatMap((a) => [a.recv, a.free]);
    let last = -9;
    return M.stabs
      .filter((q) => q.who === i)
      .sort((x, y) => x.t - y.t)
      .filter((q) => {
        if (q.t - last < 1.05 || own.some((t) => Math.abs(t - q.t) < 1.1)) return false;
        last = q.t;
        return true;
      });
  });
  const brushes = Array.from({ length: 22 }, (_, i) => M.brushes.filter((q) => q.who === i));
  /** Which side had it last. */ let has = 0;
  const carried = createManner(M);
  return (i: number, time: number, now: Moment, p: Man3): Order => {
    const s = now.scene,
      since = time - s.shot,
      team = i < 11 ? 0 : 1,
      slot = i % 11;
    let leap: Leap | undefined,
      kick: Kick | undefined,
      save: Saving | undefined,
      fall: Fall | undefined,
      grip: Grip | undefined,
      guard: Guard | undefined,
      stand: Stand | undefined,
      cheer = 0;
    for (const { a, k: nth, before, next, shot } of spells[i]!) {
      const kept = a.by === "hands" && a.out === "none";
      if (kept && time > (next?.recv ?? Infinity)) continue; // he holds it until the whistle
      const until = kept ? 9 : a.free - time;
      if (until < -0.7) continue;
      if (a.recv - time > 0.95) break;
      const to = shot?.mouth ?? (kept ? { x: 0, z: 0 } : (next?.a ?? a.b)),
        aim = Math.atan2(to.x - a.b.x, to.z - a.b.z),
        power =
          a.out === "shot" || a.out === "high" || a.out === "punt"
            ? 1
            : ease((Math.hypot(to.x - a.b.x, to.z - a.b.z) - 4) / 24);
      /* He opens his body before the ball comes: side-on when he is free, his back to the goal and himself between the man and the ball when he is not, and turns with his first touches. */
      if (
        a.by === "feet" &&
        before &&
        before.who >= 0 &&
        before.who < 11 === i < 11 &&
        (before.out === "pass" || before.out === "high") &&
        until > 0.1 &&
        time > a.recv - 1.15
      ) {
        const u = time - a.recv,
          close = nearest(nth),
          tight = 1 - ease((close - 2) / 2),
          goal = Math.atan2((team ? -1 : 1) * 52.5 - p.x, -p.z * 0.6),
          ball = Math.atan2(before.b.x - p.x, before.b.z - p.z),
          off = turnTo(ball - goal),
          place = PLACE[M.roleAt(i, time)] ?? "CM",
          o = OPEN[place]!,
          c = SHUT[place]!,
          later = ease(u / 0.5),
          deg = (o[0] * (1 - later) + o[1] * later) * (1 - tight) + (c[0] * (1 - later) + c[1] * later) * tight;
        const v = Math.hypot(p.vx, p.vz),
          firm =
            ease((u + 1.15) / 0.6) *
            (u > 0 ? 1 - ease((v - 1.8 - 0.5 * tight) / 1.5) : 1 - 0.7 * ease((v - 3) / 2.5)) *
            ease((until - 0.1) / 0.35) *
            (u > 0 ? 1 - ease((u - 0.9) / 0.8) * (1 - tight) : 1);
        if (firm > 0.01)
          stand = {
            face: goal + Math.sign(off || 1) * Math.min((deg * Math.PI) / 180, Math.abs(off) + 0.2),
            w: firm,
            shield: tight * firm * ease((u + 0.35) / 0.35),
          };
      }
      if (a.by === "touch" && a.how !== "foot") {
        if (until > -0.75) leap = { kind: a.how!, until, ball: a.b, aim };
        continue;
      }
      if (a.by === "touch" && a.out === "loose" && until < 0.4)
        kick = { kind: "pass", until, aim, ball: a.b, power: 0.3 };
      if (
        !kick &&
        until < 0.66 &&
        until > -0.64 &&
        a.by !== "gloves" &&
        (a.out === "pass" || a.out === "high" || a.out === "shot" || a.out === "punt")
      )
        kick = { kind: a.out === "pass" ? "pass" : "shot", until, aim, ball: a.b, power };
      if (a.by === "hands") {
        // catches it, turns, then throws it or lets it drop onto his boot
        const throws = a.out === "throw",
          go = kept ? Infinity : a.free - (throws ? 0.6 : 0.36),
          here = time < a.recv ? a.a : throws ? (until > 0 ? now.ball : a.b) : time > go ? M.ballOnly(go) : now.ball,
          on = ease((time - a.recv + 0.3) / 0.27),
          off = 1 - ease((time - go) / 0.13);
        if (on > 0)
          grip = {
            left: on * off,
            right: on * (throws ? (until > 0 ? 1 : 1 - ease(-until / 0.07)) : off),
            to: here,
            face: aim,
            turn: ease((time - a.recv - 0.35) / 0.7) * (1 - ease((-until - 0.25) / 0.4)),
            throwing: throws ? until : undefined,
          };
      }
    }
    if (s.goal && team === s.side && slot)
      cheer = ease((since - 0.9 - (slot % 4) * 0.14) / 0.5) * (1 - ease((time - s.end + 0.3) / 0.9));
    // A pass goes by just out of reach: he still puts a leg out for it.
    if (!kick) {
      const q = stabs[i]!.find((q) => q.t - time < 0.5 && time - q.t < 0.5);
      if (q) {
        const dx = q.x - p.x,
          dz = q.z - p.z,
          d = Math.hypot(dx, dz) || 1,
          l = Math.min(0.92, d - 0.2);
        kick = {
          kind: "pass",
          until: q.t - time,
          aim: Math.atan2(dx, dz),
          ball: { x: p.x + (dx / d) * l, y: Math.min(0.5, Math.max(0.12, q.y)), z: p.z + (dz / d) * l },
          power: 0.45,
        };
      }
    }
    // The tackle: a swing at the ball that arrives a moment late and meets a leg instead.
    if (s.foul?.offender === i && Math.abs(time - s.shot) < 0.64) {
      const v = s.foul.hit;
      kick = {
        kind: "pass",
        until: s.shot - time,
        aim: Math.atan2(v.x - s.foul.by.x, v.z - s.foul.by.z),
        ball: { x: s.foul.by.x - s.foul.beside.x * 0.75, y: 0.14, z: s.foul.by.z - s.foul.beside.z * 0.75 },
      };
    }
    const v = slot === 0 ? M.saves.find((v) => v.who === i && time >= v.at && time < v.until) : undefined;
    if (!v && slot === 0) {
      const n = M.saves.find((v) => v.who === i && time >= v.at - 0.95 && time < v.at);
      if (n && n.at - time < 0.6) grip = undefined;
      /* the save itself brings his hands to the ball */ if (n && !grip)
        stand = { face: n.face, w: ease((time - n.at + 0.95) / 0.6), shield: 0 };
    } // he reads where the shot will come from while the cross is still on its way, and has turned to it by then
    if (v) {
      save = { play: v.play, t: time - v.at, face: v.face };
      if (time < v.until - 0.36) grip = undefined;
    } // until he is up again the ball is where the save has it
    for (const d of M.downs)
      if (d.who === i && time >= d.at && time < d.until) {
        const t = time - d.at;
        if (d.from)
          fall = {
            t,
            key: d.key,
            x: d.hit.x,
            z: d.hit.z,
            vx: d.hit.vx,
            vz: d.hit.vz,
            push: d.push,
            leap: {
              kind: d.from.how as "flip" | "dive",
              until: d.at - time - 0.02,
              ball: d.from.ball,
              aim: d.from.aim,
            },
          };
        else
          fall = {
            t,
            key: d.key,
            x: d.hit.x,
            z: d.hit.z,
            vx: d.hit.vx,
            vz: d.hit.vz,
            push: d.push,
            from: d.leg ?? undefined,
          };
      }
    // The man who marks him goes up as well, a hand lower and a moment late.
    if (!leap && s.rival === i && s.how === "head" && Math.abs(time - s.shot) < 0.95) {
      const b = M.acts[M.ends[now.index]!]!.b,
        f = Math.atan2(b.x - p.x, b.z - p.z);
      leap = {
        kind: "head",
        until: s.shot + 0.05 - time,
        ball: { x: p.x + Math.sin(f) * 0.19, y: b.y - 0.2, z: p.z + Math.cos(f) * 0.19 },
        aim: f,
      };
    }
    // In the wall: hands down in front, then up together as the ball is struck. The run of the ball leaves them under it.
    if (s.set?.wall.has(i) && !fall) {
      const k = s.set.kick,
        on =
          ease((time - k + 2.3) / 0.6) *
          (1 - ease((time - k - 0.72) / 0.35)) *
          (1 - ease((Math.hypot(p.vx, p.vz) - 0.5) / 1.2));
      if (on > 0)
        guard = {
          hands: on,
          rise: hop(time - k - 0.09 - (slot % 3) * 0.03, 0.24 + (slot % 4) * 0.025) * (on > 0.3 ? 1 : 0),
        };
    }
    /* A ball close by that is not his: he goes up for it, gets out of its way, or makes himself a wall, as soon as a man can. */
    let flinch: Flinch | undefined;
    if (!save && !fall && !leap && !grip && i !== now.holder)
      for (const q of brushes[i]!) {
        if (q.from > time + 0.3) break;
        if (time > q.t + 0.75) continue;
        const dx = p.x - q.x,
          dz = p.z - q.z,
          d = Math.hypot(dx, dz) || 1,
          u = time - q.t;
        if (q.kind === "leap") {
          if (!kick && Math.abs(u) < 0.75) {
            const f = Math.atan2(-dx, -dz);
            leap = {
              kind: "head",
              until: -u,
              ball: { x: p.x + Math.sin(f) * 0.24, y: Math.min(2.45, q.y - 0.22), z: p.z + Math.cos(f) * 0.24 },
              aim: f,
            };
          }
          continue;
        }
        const w = ease((time - q.from) / Math.max(0.15, q.t - q.from + 0.02)) * (1 - ease((u - 0.07) / 0.5));
        if (w < 0.01) continue;
        const near = 1 - 0.55 * ease((d - 0.55) / 0.7),
          low = q.kind === "duck" ? 1 : q.kind === "block" ? 0.45 : 0.3;
        flinch = {
          to: Math.atan2(dx, dz),
          w: w * near * low,
          tuck: q.kind === "block" ? w : q.kind === "duck" ? 0.5 * w * near : 0,
        };
      }
    let touch: Touch | undefined; // the next touch he has to make, or the one he has just made
    if (!fall && !leap) {
      let a = 0,
        b = taps[i]!.length;
      const l = taps[i]!;
      while (a < b) {
        const m = (a + b) >> 1;
        if (l[m]!.t < time - 0.2) a = m + 1;
        else b = m;
      }
      const after = l[a + 1],
        q = after && after.t - time < 0.2 && l[a]!.t < time ? after : l[a];
      if (q && q.t - time < 0.42)
        touch = { key: q.t, until: q.t - time, x: q.x, y: q.y, z: q.z, dx: q.dx, dz: q.dz, first: q.first };
    }
    // Whoever may have to go for the ball at any moment stands ready for it: the other side close by, a keeper as soon as it comes near.
    if (now.holder >= 0) has = now.holder < 11 ? 0 : 1;
    const away = Math.hypot(now.ball.x - p.x, now.ball.z - p.z),
      live = 1 - ease((time - s.shot - 1.2) / 0.8) * (time < s.end ? 1 : 0);
    const ready =
      i === now.holder || save || fall || leap || grip || cheer
        ? 0
        : live *
          (slot === 0
            ? 0.9 * ease((40 - away) / 14)
            : team !== has
              ? ease((12 - away) / 5)
              : 0.35 * ease((9 - away) / 4));
    let sway: Sway | undefined, round: Round | undefined;
    if (!fall && !leap)
      for (const d of pasts) {
        const t = time - d.at;
        if (t < -1.3 || t > 0.8) continue;
        const mine = d.q.who === i;
        if (!mine && d.foe !== i) continue;
        const { out, way } = sidesOf(d.q),
          wrong = Math.atan2(-out.x, -out.z),
          [first, then] = SELL[d.q.past!.trick];
        if (mine) {
          const w = first * swell(t + 0.66, 0.17) - then * swell(t + 0.24, 0.2);
          if (Math.abs(w) > 0.02) sway = { to: wrong, w };
          if (d.q.past!.trick === "step") {
            const u = (t + 1.02) / 0.5;
            if (u > 0 && u < 1)
              round = {
                u: ease(u) * 0.5 + u * 0.5,
                w: ease(u / 0.22) * ease((1 - u) / 0.22),
                out: { x: -out.x, z: -out.z },
                way,
              };
          }
        } else {
          const w = 0.9 * first * swell(t + 0.42, 0.22) - 0.5 * swell(t - 0.12, 0.26);
          if (Math.abs(w) > 0.02) sway = { to: wrong, w };
        } // bites on it a moment later
      }
    const soon = (kick && kick.until > -0.2 && kick.until < 0.5) || (touch?.first && Math.abs(touch.until) < 0.4);
    const last = M.acts[M.ends[now.index] ?? -1],
      brace =
        slot === 0 && team !== s.side && last?.out === "shot" && !cheer
          ? ease((time - s.shot + 1.5) / 0.7) *
            (1 - ease((time - s.arrives - (s.saved && !s.caught ? 1.7 : 0.1)) / 0.6))
          : 0; // after a parry he is set again until the danger is over
    return {
      kick,
      touch,
      save,
      fall,
      leap,
      grip,
      guard,
      brace,
      stand: fall || save || leap || grip || guard ? undefined : stand,
      sway,
      round,
      flinch,
      ready,
      cheer,
      ...carried(i, time, now, p, !!(soon || save || fall || leap || grip || cheer)),
    };
  };
}
