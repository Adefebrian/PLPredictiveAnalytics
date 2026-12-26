/**
 * The Laws of the Game as a check on a staged match. Every time the ball is struck, the places of all 22 men are read
 * and measured: offside (Law 11), distance and wall at a free kick (Law 13), penalty (14), goal kick (16), corner (17)
 * and kick-off (8). It returns what is wrong; an empty list is a match a referee would accept.
 */
import type { Staged } from "./match.ts";
export type Breach = { law: string; t: number; act: number; who: number; by: number; kind: string };
const YARDS10 = 9.15;
/** Metres from his own goal line, for a man attacking towards 105. */
export const along = (side: number, x: number) => (side ? 52.5 - x : x + 52.5);
/** The line a man must not be beyond when a team-mate plays the ball: the ball, halfway, or the last man but one. */
export const offsideLine = (side: number, men: { x: number; z: number }[], ballX: number, out: (i: number) => boolean) => { const d = Array.from({ length: 11 }, (_, i) => (1 - side) * 11 + i).filter((i) => !out(i)).map((i) => along(side, men[i]!.x)).sort((a, b) => b - a); return Math.max(52.5, along(side, ballX), d[1] ?? 0); };

export function inspect(M: Staged): Breach[] {
  const bad: Breach[] = [], SLACK = 0.25, meant = new Set(M.scenes.flatMap((s) => (s.offside ? [s.offside.act] : [])));
  // A run that is given offside has to be offside, and by a margin the pictures can show.
  M.scenes.forEach((s) => { if (!s.offside) return; const by = along(s.side, s.offside.x) - along(s.side, s.offside.line); if (by < 0.08) bad.push({ law: "flagged but not offside", t: s.offside.pass, act: s.offside.act, who: s.offside.who, by: Math.abs(by), kind: s.goal ? "goal struck off" : "flag" }); else if (by > 3.5) bad.push({ law: "offside by a street", t: s.offside.pass, act: s.offside.act, who: s.offside.who, by, kind: "" }); });
  // A foul needs contact: nobody goes down from a man who is not there.
  M.scenes.forEach((s) => { if (!s.foul) return; const a = M.look(s.shot, s.foul.victim), b = M.look(s.shot, s.foul.offender), d = Math.hypot(a.x - b.x, a.z - b.z); if (d > 1.15) bad.push({ law: "foul without contact", t: s.shot, act: M.acts.findLastIndex((q) => q.free < s.shot + 0.05), who: s.foul.offender, by: d - 1.15, kind: "" }); });
  M.acts.forEach((q, k) => {
    if (q.who < 0 || q.out === "none" || q.by === "gloves") return; const t = q.free, side = q.who < 11 ? 0 : 1, men = Array.from({ length: 22 }, (_, i) => M.look(t, i)), ball = q.b, out = (i: number) => { const at = M.off.get(i); return at !== undefined && t > at + 1; };
    const prev = M.acts[k - 1], next = M.acts[k + 1], still = q.by === "still", scene = M.scenes.find((s) => s.set && Math.abs(s.set.kick - t) < 0.05), corner = scene?.kind === "corner", goalKick = still && q.who % 11 === 0, kickOff = still && !scene && Math.hypot(ball.x, ball.z) < 1.2 && M.lined.some((l) => t > l.from && t < l.until + 0.5) /* not a free kick that happens to lie there */, add = (law: string, who: number, by: number, kind = "") => bad.push({ law, t, act: k, who, by, kind });
    /* nobody plays a ball he has not reached; a diving header is met with the head, a body's length in front of his boots */
    { const me = men[q.who]!, d = Math.hypot(me.x - ball.x, me.z - ball.z), reach = q.how === "dive" ? 1.45 : 1.05; if (q.by !== "hands" && d > reach) add("not at the ball yet", q.who, d - reach, q.by); if (q.by === "touch") { /* struck first time from metres away from where the pass was meant to find him: the shot would have to make up for it */ const e = Math.hypot(me.x - q.to.x, me.z - q.to.z); if (e > 3.2) add("not at the ball yet", q.who, e - 3.2, "first time"); } if (q.by === "feet") { const o = M.look(q.recv, q.who), e = Math.hypot(o.x - q.a.x, o.z - q.a.z); if (e > reach) add("not at the ball yet", q.who, e - reach, "taking it"); } }
    /* offside: only the man the ball goes to, or anyone in the area at a set piece, is taken to be involved */
    if (q.out !== "loose" && q.out !== "shot" && !corner && !goalKick && !meant.has(k)) { const line = offsideLine(side, men, ball.x, out); for (let i = side * 11 + 1; i < side * 11 + 11; i++) if (i !== q.who && !out(i)) { const by = along(side, men[i]!.x) - line; if (by > SLACK) { if (next?.who === i) add("offside receiver", i, by, q.out); else if (scene) add("offside at a set piece", i, by, scene.kind); else if (by > 2) /* standing there is no offence; far beyond everyone it only looks wrong */ add("offside position", i, by, q.out); } } }
    if (scene && q.out === "shot") { const line = offsideLine(side, men, ball.x, out); for (let i = side * 11 + 1; i < side * 11 + 11; i++) if (i !== q.who && !out(i)) { const by = along(side, men[i]!.x) - line; if (by > SLACK) add("offside at a set piece", i, by, scene.kind); } }
    if (!still) return;
    /* a dead ball: the other side keeps ten yards away */
    if (goalKick) { for (let i = (1 - side) * 11; i < (1 - side) * 11 + 11; i++) if (!out(i)) { const x = along(side, men[i]!.x), z = Math.abs(men[i]!.z); if (x < 16.5 - SLACK && z < 20.16 - SLACK) add("in the area at a goal kick", i, Math.min(16.5 - x, 20.16 - z)); } }
    else for (let i = (1 - side) * 11; i < (1 - side) * 11 + 11; i++) if (!out(i)) { const d = Math.hypot(men[i]!.x - ball.x, men[i]!.z - ball.z), onLine = along(side, men[i]!.x) > 104.4 && Math.abs(men[i]!.z) < 3.8; if (d < YARDS10 - SLACK && !onLine) add("nearer than ten yards", i, YARDS10 - d, scene?.kind ?? (kickOff ? "kick-off" : "free kick")); }
    if (kickOff) for (let i = 0; i < 22; i++) if (i !== q.who && !out(i)) { const by = along(i < 11 ? 0 : 1, men[i]!.x) - 52.5; if (by > SLACK) add("beyond halfway at a kick-off", i, by); }
    if (scene?.kind === "penalty") {
      for (let i = 0; i < 22; i++) if (i !== q.who && i !== (1 - side) * 11 && !out(i)) { const x = along(side, men[i]!.x), z = Math.abs(men[i]!.z), d = Math.hypot(men[i]!.x - ball.x, men[i]!.z - ball.z); if (x > 88.5 + SLACK && z < 20.16 - SLACK) add("in the area at a penalty", i, Math.min(x - 88.5, 20.16 - z)); else if (d < YARDS10 - SLACK) add("inside the arc at a penalty", i, YARDS10 - d); }
      const g = 105 - along(side, men[(1 - side) * 11]!.x); if (Math.abs(g) > 0.45) add("keeper off his line at a penalty", (1 - side) * 11, Math.abs(g));
    }
    if (scene?.set?.wall.size) {
      const wall = [...scene.set.wall], goal = { x: side ? -52.5 : 52.5, z: 0 }, mid = wall.reduce((s, i) => s + men[i]!.z, 0) / wall.length, toPost = (g: number) => Math.abs(ball.z + ((g * 1.9 - ball.z) * YARDS10) / Math.hypot(goal.x - ball.x, g * 1.9 - ball.z) - mid), /* from the middle either post may be the one it covers */ near = { x: goal.x, z: (Math.abs(ball.z) < 1 ? (toPost(1) < toPost(-1) ? 1 : -1) : Math.sign(ball.z)) * 1.9 }, l = Math.hypot(near.x - ball.x, near.z - ball.z), u = { x: (near.x - ball.x) / l, z: (near.z - ball.z) / l }, a = wall.map((i) => ({ i, deep: (men[i]!.x - ball.x) * u.x + (men[i]!.z - ball.z) * u.z, wide: (men[i]!.z - ball.z) * u.x - (men[i]!.x - ball.x) * u.z })).sort((x, y) => x.wide - y.wide), mean = a.reduce((s, x) => s + x.deep, 0) / a.length;
      for (const m of a) if (Math.abs(m.deep - mean) > 0.12) add("wall not in line", m.i, Math.abs(m.deep - mean)); a.slice(1).forEach((m, j) => { const g = m.wide - a[j]!.wide; if (g > 0.68 || g < 0.4) add("gap in the wall", m.i, g); }); const middle = (a[0]!.wide + a.at(-1)!.wide) / 2; if (Math.abs(middle) > 0.6) add("wall not in front of the ball", wall[0]!, Math.abs(middle)); for (const m of a) if (Math.hypot(M.look(t, m.i).vx, M.look(t, m.i).vz) > 0.5) add("wall still moving", m.i, Math.hypot(M.look(t, m.i).vx, M.look(t, m.i).vz));
      if (wall.length >= 3) for (let i = side * 11 + 1; i < side * 11 + 11; i++) if (i !== q.who && !out(i)) { const d = Math.min(...wall.map((w) => Math.hypot(men[w]!.x - men[i]!.x, men[w]!.z - men[i]!.z))); if (d < 1 - 0.05) add("attacker in the wall", i, 1 - d); }
    }
    void prev;
  });
  return bad;
}
/** The breaches counted by law, worst first. */
export const summary = (list: Breach[]) => { const m = new Map<string, { n: number; worst: number }>(); for (const b of list) { const e = m.get(b.law) ?? { n: 0, worst: 0 }; e.n++; e.worst = Math.max(e.worst, b.by); m.set(b.law, e); } return [...m].sort((a, b) => b[1].n - a[1].n).map(([law, e]) => `${String(e.n).padStart(4)}  ${law}, worst ${e.worst.toFixed(2)}`).join("\n") || "   0  nothing wrong"; };
