/**
 * Turns one sampled match into something watchable. Shots, goals, saves, cards
 * and their minutes come from the model. Runs and passes between them are
 * illustrated: the data holds no player tracking.
 *
 * Two rules hold everywhere. People have limits: nobody runs faster, starts,
 * stops or turns harder than a footballer can. And the ball never moves by
 * itself: every flight starts at a boot or a hand and then belongs to flight.ts.
 * The whole match is worked out once at load, then read back at any time, so
 * scrubbing lands on exactly the same picture as playing.
 */
import { restsAt } from "../../../assets/footballer/fall.ts";
import { chooseSave, fits, keeps, poseAt, solveSave, upAfter, type SaveKind, type SavePlay } from "../../../assets/footballer/keeper.ts";
import { placesOf, reseat, rowsOf, stand, type Shape, type Slot } from "./forms.ts";
import { inspect } from "./laws.ts";
import { looks, route, type Link, type Spot } from "./choose.ts";
import { foeAt, ghost, keyTouch, levelAt, manAt, pickPast, sidesOf, touchesOf, type Gift, type Past, type Take } from "./takeon.ts";
import { PLACE } from "../../../assets/footballer/bearing.ts";
import { CALM, chances, GROUP_OF, lastLine, leans, open, runFrom, sought, type Sight as Seen, type Trait, type Traits } from "./brain.ts";
import HANDLING from "../../../data/handling.json";
import { officials, onScreen, reviewTime } from "./officials.ts";
import { direct, HALF_X, loose, pass, passTime, R, settles, shotTime, STEP, still, tick, fly, type Ball, type P3, type Push } from "./flight.ts";

export type Ev = { t: number; side: "home" | "away"; type: string; player: string; assist?: string; xg?: number; x?: number; y?: number; origin?: string; contact?: string; technique?: string; card?: string; victim?: string; /** A goal by a man of the other side, into his own net. */ own_goal?: boolean; goal_struck_off?: boolean; check?: string; decision?: string; reason?: string; /** Where it crosses the goal line, seen by the man shooting: metres right of the middle, metres up. */ aim?: number[] };
export type Man = { player: string; position: string };
export type V2 = { x: number; z: number };
export type Man3 = V2 & { vx: number; vz: number };
/** One spell on the ball. `who` is a place on the pitch, 0 to 21, or -1 when a new ball is put in play from outside. */
export type Act = {
  /** A defender turns it into his own net: the ball stays with the side that attacks. */ own?: boolean;
  who: number; recv: number; free: number; /** Where the man is when it starts and ends. */ from: V2; to: V2;
  /** Dribbled, lying still while he runs up, in the hands, a touch of the gloves, a new ball, or met once in the air or on the move. */ by: "feet" | "still" | "hands" | "gloves" | "new" | "touch";
  /** For a single touch: with what, how fast he comes in and which way. Its height is `y`. */ how?: How; run?: V2; pace?: number;
  /** How far a dribble swings out from the straight line. */ bend?: number; /** He could take a man on in this spell: nothing fixes where it starts. */ able?: boolean; /** He does. */ past?: Past;
  /** How it leaves him. `lost`: taken off his feet. */ out: "pass" | "high" | "throw" | "punt" | "shot" | "loose" | "lost" | "none";
  /** The pass was for this man, but someone gets there first. */ meant?: { who: number; at: V2 };
  /** Cuts a pass out: where he waits, off the line, until it is struck. */ lurk?: V2; /** Wins the ball off a man's feet with this touch. */ tackle?: boolean;
  /** For a loose ball: where it comes to rest, and the angle it leaves at. */ land?: V2; angle?: number; /** Height of a new ball. */ y?: number;
  /** Where the ball really is at both ends, once everybody has been walked. */ a: P3; b: P3;
};
export type How = "foot" | "head" | "flip" | "dive";
/** A tackle won or a pass cut out, as the forecast counts them for each man of this match. Where and when it happens is worked out on the pitch. */
export type Work = { side: 0 | 1; player: string; kind: "tackle" | "cut"; /** False where nobody has counted them for this match: played out, but in no table. */ counted: boolean };
/** One of them in the film: man `i` wins the ball with spell `act`. */
export type Duel = Omit<Work, "kind"> & { kind: Work["kind"] | "past"; act: number; i: number; t: number; /** The other man in it. */ foe?: number; /** A tackle that stopped a man who tried to go past. */ stopped?: string | undefined };
/** Everybody's place while the ball lies still, and where they run once it is struck. */
export type SetPiece = { kind: string; from: number; kick: number; until: number; spots: (V2 | null)[]; runs: (V2 | null)[]; wall: Set<number>; /** Which way the wall faces: at the ball. */ toward: V2 | null; /** Whoever is to meet a free kick swung in: he starts from behind the line before it is struck and is at speed when he passes it. */ runner: number };
/** A look at the pictures: play waits from `from` until the decision at `until`. */
export type Check = { about: "goal" | "penalty" | "red card"; decision: string; reason?: string; side: 0 | 1; player: string; from: number; until: number; scene: number; /** The referee goes to the screen beside the pitch himself. */ screen: boolean };
/** The keeper's part in a shot on target: which save, where he waits for it, when and where he meets the ball (or falls short of it). */
export type Block = { kind: SaveKind; hands: 1 | 2; held: boolean; begin: number; meets: number; wait: V2; /** Where his feet take him while the ball is on its way. */ near: V2; to: P3; into: P3; stays: number };
/** That save as it is really made, from where he really stood. The whole of him follows from it, and so does the ball while he has it. */
export type Stopping = { who: number; scene: number; at: number; until: number; meets: number; kind: SaveKind; hands: 1 | 2; held: boolean; goal: boolean; face: number; off: number; play: SavePlay };
export type Scene = {
  gk: Block | null;
  /** Corner, free kick, penalty or open play, and what meets the ball. */ kind: string; how: How; set: SetPiece | null; /** It went in and it counts. A goal that is struck off is still a ball in the net. */ stands: boolean; /** The run that was offside: when the ball was played, by whom, how far beyond the line, when the flag goes up, and once walked where the line and the man were. */ offside: { pass: number; act: number; who: number; over: number; flag: number; line: number; x: number } | null; /** Who gets the free kick that follows, and where. */ stop: { side: 0 | 1; spot: V2 } | null; /** Which check belongs to it, or -1. */ check: number; /** Goes up for the header with him. */ rival: number;
  ev: Ev; /** When the ball is in play again after the scene before. */ alive: number; start: number; shot: number; end: number; side: 0 | 1; saved: boolean; goal: boolean; /** Held, or pushed away. */ caught: boolean;
  mouth: P3; /** When the ball gets there. */ arrives: number; /** Where the model put the shot. */ spot: V2; /** Everyone in the scene the model names. */ cast: { i: number; name: string }[]; /** The man the camera and the crowd care about. */ star: number;
  /** A card is shown as the foul before it. Who was fouled, and how, is illustrated; the card, the player and the minute are the model's. */
  foul: { victim: number; offender: number; beside: V2; red: boolean; /** The card that is shown, even if it is taken back later. */ card: "yellow" | "red" | null; /** Position and speed of both at the contact, once walked. */ hit: Man3; by: Man3 } | null;
};
/** Time on the ground: from losing his feet to standing again. */
export type Down = { who: number; at: number; until: number; key: number; foul: boolean; hit: Man3; push: V2; leg: V2 | null; /** Comes down from an overhead kick or a diving header. */ from?: { how: How; ball: P3; aim: number } };
export type Moment = { minute: number; ball: P3; /** Which way up the ball is. */ turn: ArrayLike<number>; holder: number; /** Sent off and out of sight. */ gone: boolean[]; scene: Scene; index: number; men: Man3[]; score: [number, number]; ballSeen: boolean };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** How much room two men leave each other when their ways cross, centre to centre, and the least their bodies allow. */
const SHOULDERS = 0.85, BODIES = 0.46;
const AFTER = 2.1, AFTER_GOAL = 5.4, AFTER_FOUL = 5, AFTER_FLAG = 2.6, LYING = 4.6, HZ = 30, BOOT = 0.42, TOP = 8.6;
/** What legs can do, in m/s and m/s²: quickest start, fastest run, hardest braking and turning, and how fast a push builds up. */
/** How hard a man runs for a place he is not needed in at once: metres he only walks, top speed for each metre more, extra near the ball, and how hard he pushes off. */
/** Seconds each side is ahead of the ball in its thoughts: with it, and without it. */
const LEAD = { has: 4.2, not: 1.3 };
/** Metres a second nobody in this place goes beyond when the ball is not near him: with it, and without it. */
const PACES: Record<string, readonly [number, number]> = { CB: [4.5, 9], FB: [7, 9], DM: [4.8, 5.4], CM: [5.4, 5.3], AM: [6, 4.8], W: [6.4, 4.9], CF: [6, 3.8] };
/** By place: metres further forward with the ball, and how much wider with it and without it. */
const HABIT: Record<string, readonly [number, number, number]> = { CB: [0, 1.08, 0.94], FB: [2.5, 1.04, 0.92], DM: [2, 1.45, 1.4], CM: [2.5, 1.2, 1.25], AM: [2.5, 1.5, 1.3], W: [3.5, 1.2, 1.2], CF: [2, 1.4, 1.35] };
const EFFORT = { walk: 1.5, easy: 3, more: 0.34, near: 1.5, push: 1.9 };
/** Averages pull every man to the middle: this gives a side the width real sides have at any one moment. */
const WIDE = 1.1;
const LEGS = { start: 7.4, fastest: 9.4, /** Nobody runs faster than this: 36.7 km/h. */ limit: 10.2, brake: 6.6, turn: 6.6, build: 0.085 };
const HOLD = { ahead: 0.33, high: 1.14 }, WINDUP = 0.62, COCKED = 0.17, DROP = 0.36;
const round2 = (v: number) => Math.round(v * 100) / 100;
/** Plain square root: the same to the last digit in every engine, which Math.hypot is not, and much faster. */
const len = (x: number, z: number) => Math.sqrt(x * x + z * z);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), mixv = (a: number, b: number, t: number) => a + (b - a) * t, on = (t: number) => Math.round(t / STEP) * STEP;
const ease = (t: number) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
const inOut = (t: number) => { const c = clamp(t, 0, 1); return c < 0.5 ? 4 * c ** 3 : 1 - (-2 * c + 2) ** 3 / 2; };
const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gapOf = (a: V2, b: V2) => len(a.x - b.x, a.z - b.z), towards = (a: V2, b: V2): V2 => { const d = gapOf(a, b) || 1; return { x: (b.x - a.x) / d, z: (b.z - a.z) / d }; }, plus = (a: V2, d: V2, k: number): V2 => ({ x: a.x + d.x * k, z: a.z + d.z * k });

const world = (side: number, x: number, y: number): V2 => (side ? { x: 52.5 - x, z: 34 - y } : { x: x - 52.5, z: y - 34 });
/** Metres from his own goal line, for a man attacking the goal at 105. */
const along = (side: number, x: number) => (side ? 52.5 - x : x + 52.5);
const isCard = (e: Ev) => e.type === "yellow" || e.type === "red";
/** Who goes forward for a dead ball, and who defends one: first come first. */
const UP: Record<string, number> = { CF: 0, LCB: 1, CB: 1, LF: 2, AM: 3, LW: 3, LM: 4, DM: 5, LDM: 5, LB: 7, LWB: 7 }, BACK: Record<string, number> = { LCB: 0, CB: 0, DM: 1, LDM: 1, LB: 2, LWB: 2, LM: 3, AM: 4, LW: 5, LF: 6, CF: 7 };

/** Real spells on the ball for each position, shortest first: seconds, metres covered, metres made, degrees off straight ahead (outward positive). */
const SPELLS = HANDLING.roles as unknown as Record<string, [number, number, number, number][]>, NEXTBEST: Record<string, string> = { DM: "LDM", LF: "AM", LWB: "LB", CB: "LCB" };
type Spell = { s: number; from: [number, number]; bend: number; once: boolean };
/** One of those spells for a man of this role who ends it at (x, y) and passes toward (nx, ny). Four draws, always. */
function handle(role: string, x: number, y: number, nx: number, ny: number, ahead: boolean, rand: () => number, /** Takes men on more often than others in his place, or less: a longer way with it, or a shorter one. */ carry = 0): Spell {
  const l = SPELLS[role] ?? SPELLS[NEXTBEST[role] ?? "LM"]!, a = rand() ** Math.exp(-1.3 * carry), b = rand(), c = rand(), swing = rand() < 0.5 ? -1 : 1, fits = (q: number[]) => q[0]! <= 3.6 && q[2]! <= Math.max(0.6, q[0]!) * 5.6, first = l[Math.floor(a * l.length)]!, q = fits(first) ? first : l.filter(fits)[Math.floor(b * l.filter(fits).length)]!;
  const once = q[0] < 0.25, s = once ? 0 : Math.max(0.55, Math.min(4.2, q[0] * (0.94 + c * 0.12) * Math.exp(0.35 * carry))), far = once ? 0 : Math.max(0.5, Math.min(q[2] * Math.exp(0.7 * carry), s * 5.6)), out = y >= 34 ? 1 : -1;
  /* he goes the way such men go, but never so far round that the pass would have to leave behind his back */
  let way = (Math.max(-1, Math.min(1, q[3] / 180)) * Math.PI) * out; if (ahead) way = Math.max(-1.2, Math.min(1.2, way)); const pass = Math.atan2(ny - y, nx - x), off = Math.atan2(Math.sin(way - pass), Math.cos(way - pass)); if (Math.abs(off) > 1.35) way = pass + Math.sign(off) * 1.35;
  const from: [number, number] = [Math.min(103, Math.max(2, x - Math.cos(way) * far)), Math.min(66.4, Math.max(1.6, y - Math.sin(way) * far))], bend = s > 0.9 ? swing * Math.min(1.5, Math.sqrt(0.375 * far * Math.max(0, Math.min(q[1], far * 1.5) - far)), (3.2 * s * s) / 9.87) : 0;
  return { s, from, bend, once };
}

/** Three ways such a man could go with it; he takes the one with the most open grass in front of him. */
function carryOn(role: string, x: number, y: number, nx: number, ny: number, ahead: boolean, rand: () => number, carry: number, foes: readonly Spot[]): Spell {
  let best: Spell | null = null, top = -1; for (let i = 0; i < 3; i++) { const m = handle(role, x, y, nx, ny, ahead, rand, carry), dx = x - m.from[0], dy = y - m.from[1], l = len(dx, dy); let open = 14;
    if (!m.once && l > 0.8) { const ux = dx / l, uy = dy / l; for (const f of foes) { const fx = f.x - m.from[0], fy = f.y - m.from[1], u = fx * ux + fy * uy, w = Math.abs(fy * ux - fx * uy); if (u > 0 && w < 1.2 + u * 0.18) open = Math.min(open, u); } if (Math.abs(ux) > 1e-3) open = Math.min(open, ((ux > 0 ? 105 : 0) - m.from[0]) / ux); if (Math.abs(uy) > 1e-3) open = Math.min(open, ((uy > 0 ? 68 : 0) - m.from[1]) / uy); }
    if (open > top + 0.5) { top = open; best = m; } } return best!;
}

/** Seconds a ball swung in through the air needs to reach a head or a boot. */
const crossTime = (d: number) => 0.5 + d / 27;
/** The spin a shot is given: hit through for a low one, a little lift and bend otherwise. */
const shotFrom = (from: P3, mouth: P3, seconds: number): Ball => { const d = gapOf(mouth, from), low = mouth.y < 0.6; return direct(from, mouth, seconds, low ? -4 : 9 + d * 0.5, (mouth.z > from.z === mouth.x > 0 ? -1 : 1) * Math.min(22, d)); };
/** A free kick is struck just softly enough to clear the men ten yards away, who jump. */
const overWall = (at: V2, m: V2, y: number, seconds: number) => { let T = seconds; for (let i = 0; i < 16; i++) { const b = shotFrom({ x: at.x, y: R, z: at.z }, { ...m, y }, T); let n = 0; while (len(b.x - at.x, b.z - at.z) < 9.3 && n++ < 200) tick(b); if (b.y > 2.36) break; T *= 1.045; } return T; };

/** A free kick swung in: how far behind the line its target waits, in metres, and how long before the kick he goes, in seconds. */
const RUN_UP = { back: 3.1, lead: 1.02 };
/** Ten yards, and the distance shoulders take up in a wall. */
const TEN = 9.32, SHOULDER = 0.5;
type Places = { spots: (V2 | null)[]; runs: (V2 | null)[]; wall: Set<number>; toward: V2 | null; marker: number; first: number };
const places = (side: 0 | 1) => { const S: Places = { spots: Array(22).fill(null), runs: Array(22).fill(null), wall: new Set(), toward: null, marker: -1, first: -1 }, put = (who: number | undefined, x: number, y: number, rx = x, ry = y) => { if (who === undefined) return; S.spots[who] = world(side, x, y); S.runs[who] = world(side, rx, ry); }; return { S, put }; };
/** Men shoulder to shoulder, ten yards off, square to the ball, covering the post nearer to it. Returns how deep the line reaches. */
function buildWall(side: 0 | 1, S: Places, put: ReturnType<typeof places>["put"], who: number[], X: number, Y: number) {
  const f = Y >= 34 ? 1 : -1, tx = 105 - X, ty = 34 + f * 1.9 - Y, l = len(tx, ty), ux = tx / l, uy = ty / l, a = world(side, X, Y), b = world(side, X + ux, Y + uy); let deep = 0;
  who.forEach((w, i) => { const o = (i - (who.length - 1) / 2) * SHOULDER, x = X + ux * TEN - uy * o, y = Y + uy * TEN + ux * o; put(w, x, y); S.wall.add(w); deep = Math.max(deep, x); }); S.toward = { x: a.x - b.x, z: a.z - b.z }; return { deep, y: Y + uy * TEN, half: ((who.length - 1) / 2) * SHOULDER * Math.abs(ux) };
}
/**
 * Places for a corner or a free kick swung in, in the attacking side's own measure (its goal at 0, the other at 105).
 * Real ones, from tracking: six attackers in the box, nine or ten defenders. At a free kick the defence holds one level
 * line and the attackers wait on it, so nobody is offside when the ball is struck; at a corner there is no offside.
 */
function setBox(side: 0 | 1, corner: boolean, f: number, X: number, Y: number, lie: [number, number], shooter: number, mates: number[], foes: number[]) {
  const { S, put } = places(side), line = corner ? 0 : Math.max(88.7, lie[0] + 2), striker = foes.at(-1)!, free = foes.filter((w) => w !== striker), box: { who: number; x: number; y: number; rx: number; ry: number }[] = [];
  put(striker, 57, 34 - f * 5); const up = mates.slice(0, Math.min(5, free.length - (corner ? 2 : 3))), rest = mates.slice(up.length);
  const rows = corner ? [[92.5, 1.5, 98.5, 3], [94, -5, 99, -3.5], [95.5, 6.5, 100.5, 4.5], [89.5, -2, 95, -6], [90, 5.5, 96, 9]] : [[0, 0, 96, 1], [0, -4.4, 97, -3.5], [0, 4.5, 97.5, 5.5], [0, -8.8, 95.5, -8], [0, 9, 94, 9]];
  const sx = corner ? clamp(X - 6.5, 80, 97) : Math.min(line - 0.7, X - 1.5) - RUN_UP.back, sy = clamp(Y - f * 2.5, 14, 54); box.push({ who: shooter, x: sx, y: sy, rx: X, ry: Y }); put(shooter, sx, sy, X - 1, Y);
  up.forEach((who, i) => { const r = rows[i]!; let x = corner ? r[0]! : line - 0.7 - (i % 2) * 0.5, y = 34 + f * r[1]!, rx = r[2]!, ry = 34 + f * r[3]!; for (const b of box) if (len(x - b.x, y - b.y) < 2) y = b.y + (y >= b.y ? 2.1 : -2.1); if (len(rx - X, ry - Y) < 2.6) { rx -= 2; ry += ry >= Y ? 2.2 : -2.2; } put(who, x, y, rx, ry); box.push({ who, x, y, rx, ry }); });
  // One waits at the edge for what drops there, two stay behind to stop a break.
  const [edge, ...stay] = rest; if (corner || rest.length > 2) { put(edge, corner ? 83 : 80, 34 + f * 2, 85, 34 + f); stay.forEach((w, i) => put(w, 57 - i * 3, i % 2 ? 24 : 44)); } else rest.forEach((w, i) => put(w, 57, i ? 24 : 44));
  if (corner) { put(free.pop(), 103.4, 34 + f * 3.3, 103.4, 34 + f * 3.3); if (free.length > box.length) put(free.pop(), 99.4, 34 + f * 5.6, 99.8, 34 + f * 4.8); if (free.length > box.length) put(free.pop(), 85.5, 34 - f * 1, 87.5, 34); }
  else { if (free.length >= box.length + 2) buildWall(side, S, put, [free.pop()!, free.pop()!], lie[0], lie[1]); if (free.length > box.length) put(free.pop(), line, 34 + f * 12, 97, 34 + f * 7); }
  // Everyone else picks up a man: goal side of him at a corner, level with him on the line at a free kick.
  free.forEach((who, i) => { const m = box[i]; if (!m) { put(who, corner ? 97 : line, 34 - f * 7, 98, 34 - f * 4); return; } const u = len(105 - m.x, 34 - m.y) || 1, v = len(105 - m.rx, 34 - m.ry) || 1, rx = m.rx + ((105 - m.rx) / v) * 1.25, ry = m.ry + ((34 - m.ry) / v) * 1.25; if (corner) put(who, m.x + ((105 - m.x) / u) * 1.3, m.y + ((34 - m.y) / u) * 1.3, rx, ry); else put(who, line, m.y + (m.y > 34 ? -1.05 : 1.05), rx, ry); });
  S.marker = free[0] ?? -1; S.first = free[1] ?? free[0] ?? foes[0]!; return S;
}
/** Places for a penalty: everyone but two outside the area and the arc, behind the ball, men of both sides next to each other. */
function setPenalty(side: 0 | 1, mates: number[], foes: number[]) {
  const { S, put } = places(side), ys = [-2, 2.2, -5.3, 5.5, -8.7, 8.9, -11.2, 11.5, -13.9, 14.2, -16.8, 17], on: number[] = [], a = [...mates], d = foes.slice(0, -1); put(foes.at(-1), 58, 38);
  while (on.length < 12 && (a.length > 2 || d.length)) { if (d.length) on.push(d.shift()!); if (a.length > 2) on.push(a.shift()!); } on.slice(0, 12).forEach((who, i) => { const y = ys[i]!, x = Math.abs(y) < 7.4 ? 94 - Math.sqrt(9.6 ** 2 - y * y) : 87.7; put(who, x, 34 + y, 97 + (i % 3), 34 + y * 0.7); });
  a.forEach((w, i) => put(w, 60 - i * 3, i ? 22 : 46)); on.slice(12).forEach((w, i) => put(w, 70, 20 + i * 12)); d.forEach((w, i) => put(w, [84, 84, 77][i] ?? 70, 34 + ([-20.5, 20.8, 0][i] ?? 0), 90, 34 + ([-15, 15, 0][i] ?? 0))); return S; // nobody is left to wander: the law wants all of them out of the area
}
/** Places for a free kick struck at goal: the wall, a level line beside it, and every attacker on that line has a man on him. */
function setShot(side: 0 | 1, X: number, Y: number, mates: number[], foes: number[]) {
  const { S, put } = places(side), d = len(105 - X, 34 - Y), men = Math.min(foes.length - 3, d < 21 ? 5 : d < 27 ? 4 : 3), f = Y >= 34 ? 1 : -1, tall = foes.slice(0, -1).filter((_, i) => i >= 2).slice(0, men), rest = foes.slice(0, -1).filter((w) => !tall.includes(w)), W = buildWall(side, S, put, tall, X, Y); put(foes.at(-1), 58, 34 + f * 6);
  const gap = W.half + 1.9, ys = [-f * gap, f * gap, -f * (gap + 3.3), f * (gap + 3.3), -f * (gap + 7)].map((v) => W.y + v).filter((y) => y > 9 && y < 59).slice(0, rest.length); let line = W.deep + 0.12; for (const y of ys) line = Math.max(line, X + Math.sqrt(Math.max(0, 9.5 ** 2 - (Math.abs(y - Y) - 1) ** 2)));
  ys.forEach((y, i) => { const goalward = y > 34 ? -1 : 1, man = rest.shift(), n = clamp(line + 7, 92, 101); put(mates.shift(), line - 0.75, y, n, y + goalward * 2.5); let dy = y + goalward * 1.05; if (Math.abs(dy - W.y) < W.half + 0.75) dy = y - goalward * 1.05; put(man, line, dy, n + 0.8, dy + goalward * 2.5); void i; });
  rest.forEach((w, i) => put(w, line - 6, 34 + (i % 2 ? 9 : -9))); // the spare men wait for the ball that comes back
  put(mates.shift(), X - 2.6, Y - f * 2.4); mates.forEach((w, i) => put(w, i ? 58 - i * 2 : Math.min(X - 7, 74), 34 + (i % 2 ? 11 : -9))); return S;
}

/* ---------- the plan: who has the ball, when, and how it leaves him ---------- */
/** What the plan needs besides the events: extra time before each spell on the ball. Small enough to ship with the page. */
export type Patience = Record<number, number>;
export type Aside = Record<string, [number, number]>;
type Lined = { t: number; slots: Slot[]; shape: string };
/** One side has the ball until man `w` of the other wins it. Places in the measure of the side that loses it, except `hold` and `go`: where the winner has the ball, and how far he takes it, in his own. */
type Leg<W = number> = { team: 0 | 1; men: Link[]; spells: Spell[]; work: W; w: number; at: [number, number]; lurk: [number, number]; meant: Link | null; knock: [number, number]; hold: [number, number]; go: [number, number] };
/** How the ball gets to one scene, once everybody has been seen to stand where it needs them: the duels on the way, and every man of the last move with his place. */
export type Made = { legs: Leg[]; last: [number, number]; spots: [number, number, number][]; /** What each of them does with it; `from` counts from his place. */ takes: Spell[] };
/** Where everybody was at one moment of the last time through, in the measure of the side with the ball: x, y and both speeds, own men first. */
type Snap = { team: number; x: number; y: number; at: Float32Array };
/** What is known before a plan is drawn: ways already settled, where people stood last time, how often a way was drawn anew, and what each man is like. */
/** Seconds in hand for the man who plays spell k stand under HURRY + k, beside the waits themselves. */
const HURRY = 1e5;
type Story = { made: Map<number, Made>; memory: Map<number, Snap[]>; tries: Map<number, number>; traits: Traits; /** Runs with the ball in which a man is taken on, by number of the spell. */ past: Record<number, Past>; /** How often each man tries it, as the forecast draws it. */ takes: readonly Take[]; /** What each man is like. */ gifts: Record<string, Gift> };
/** One substitution as the forecast draws it. */
export type Sub = { t: number; side: 0 | 1; off: string; on: string; reason?: "tactical" | "injury" };
/** The same one in the film: man `i` leaves, someone else takes his place. `from` is the stop in play, `at` the moment the new man steps on, `x` where. Not `seen`: done in the break, or while the camera was elsewhere. */
export type Swap = Sub & { i: number; from: number; at: number; x: number; seen: boolean };
function plan(events: Ev[], eleven: [Man[], Man[]], place: Map<string, string>, wait: Patience, forms: [Shape[], Shape[]] | null, subs: Sub[], /** Balls that someone was found standing in the way of: played over the top. */ lift: ReadonlySet<number>, /** Balls inside a move that would have run into someone, as scene:from>to. He looks for another man. */ shut: ReadonlySet<string>, /** Steps a man takes aside so that the ball can reach him, or leave him: scene:place in the move, metres forward and across. */ aside: Aside, /** Tackles and interceptions to be played out. */ works: readonly Work[], story: Story) {
  /** Where each move begins among the spells on the ball, and how many men it goes through. */
  const moves: { from: number; n: number }[] = [];
  let rand = mulberry(20261226); const firsts: number[] = [], acts: Act[] = [], scenes: Scene[] = [], checks: Check[] = [], /** The act that ends each scene: the shot, or the ball lost to a foul. */ ends: number[] = [];
  /** Who stands where, from when: man i of a side has `slots[i]`. Changes of shape happen while the ball is away from goal. */
  const shapes = forms ?? ([[{ from: 0, shape: "4-3-3" }], [{ from: 0, shape: "4-3-3" }]] as [Shape[], Shape[]]), seats = [0, 1].map((team) => [{ t: -1, slots: placesOf(shapes[team]![0]!.shape), shape: shapes[team]![0]!.shape }]) as [Lined[], Lined[]], took = [0, 1].map(() => Array.from({ length: 11 }, (_, i) => i)), step = [0, 0];
  const form = (minute: number, t: number) => { for (const team of [0, 1]) while (shapes[team]![step[team]! + 1] && shapes[team]![step[team]! + 1]!.from <= minute) { const a = placesOf(shapes[team]![step[team]!]!.shape), b = placesOf(shapes[team]![++step[team]!]!.shape); took[team] = reseat(a, b, took[team]!); seats[team]!.push({ t, slots: took[team]!.map((i) => b[i]!), shape: shapes[team]![step[team]!]!.shape }); } }, slots = (team: number) => seats[team]!.at(-1)!.slots;
  /** Sent off: when he starts to walk. From then on nobody passes to him. */
  const off = new Map<number, number>(), on11 = (team: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((i) => !off.has(team * 11 + i));
  /** Men of certain lines still on the pitch; with a `y`, nearest to that side of the pitch first. */
  const line = (team: number, which: string, y?: number) => { let l = on11(team).filter((i) => which.includes(slots(team)[i]!.line)); if (!l.length) l = on11(team); return y === undefined ? l : l.sort((a, b) => Math.abs(slots(team)[a]!.y - y) - Math.abs(slots(team)[b]!.y - y)); };
  const nearest = (team: number, which: string, to: V2, not: (i: number) => boolean = () => false) => { const l = line(team, which).filter((i) => !not(i)), all = l.length ? l : on11(team).filter((i) => !not(i)), g = (i: number) => { const s = slots(team)[i]!; return gapOf(world(team, s.x, s.y), to); }; return all.sort((a, b) => g(a) - g(b))[0]!; };
  const ranked = (team: number, by: Record<string, number>, not: number[]) => on11(team).map((i) => team * 11 + i).filter((w) => !not.includes(w)).sort((a, b) => by[slots(team)[a % 11]!.role]! - by[slots(team)[b % 11]!.role]!);
  /** Who has each place: seated for his formation already, or sorted into it by position. */
  const names = eleven.map((men) => { const l = ["Goalkeeper", "Defender", "Midfielder", "Forward"], pool = forms ? men : [...men].sort((a, b) => l.indexOf(a.position) - l.indexOf(b.position)); return Array.from({ length: 11 }, (_, i) => pool[i]?.player ?? ""); });
  const crewed = names.map((n) => [...n]), swaps: Swap[] = [], queue: Sub[] = [], fresh = new Set<number>(); let due = 0;
  const change = (q: Sub, from: number, at: number, seen: boolean) => { const j = crewed[q.side]!.indexOf(q.off), i = q.side * 11 + j; if (j < 0 || off.has(i) || crewed[q.side]!.includes(q.on)) return false; crewed[q.side]![j] = q.on; fresh.add(i); const near = swaps.filter((w) => w.seen && w.from === from && w.side === q.side).length; swaps.push({ ...q, i, from, at: Math.round(at * HZ) / HZ, seen, x: (q.side ? 1 : -1) * (0.9 + near * 1.05) }); return true; };

  /* what is staged: every chance, every card, every offside, and every check that changed something */
  const vars = events.filter((e) => e.type === "var"), twin = (v: Ev) => events.some((e) => e !== v && e.player === v.player && Math.abs(e.t - v.t) < 0.6 && (e.type === "offside" || (e.type === "goal" && v.decision === "goal given") || (e.type === "red" && v.decision === "red card given")));
  const shots = events.filter((e) => ((e.type === "shot" || e.type === "goal") && e.x !== undefined) || (isCard(e) && place.get(e.player) !== "Goalkeeper") || (e.type === "offside" && e.x !== undefined && place.get(e.player) !== "Goalkeeper") || (e.type === "var" && e.decision !== "penalty given" && !twin(e) && place.get(e.player) !== "Goalkeeper")).sort((a, b) => a.t - b.t);
  const pool = works.map((w) => ({ ...w, /** The scene it is played out before. */ used: -1 })), duels: Duel[] = [], draw = (u: number[], r: number) => { const m = Math.max(...u), e = u.map((v) => Math.exp(v - m)); let a = r * e.reduce((x, y) => x + y, 0); for (let i = 0; i < e.length; i++) { a -= e[i]!; if (a <= 0) return i; } return e.length - 1; };
  let lurking: { who: number; at: V2 } | null = null;
  const none = (): P3 => ({ x: 0, y: R, z: 0 }), act = (q: Omit<Act, "a" | "b">) => { const a: Act = { ...q, recv: on(q.recv), free: on(q.free), a: none(), b: none() }; if (lurking && lurking.who === q.who) { a.lurk = lurking.at; lurking = null; } acts.push(a); return a; };
  /** Everyone gets back into his own half before a kick-off: from when, until when. */
  const lined: { from: number; until: number; side: number }[] = [], kicks: { /** Moment the ball is kicked, and the minute on the clock then. */ at: number; minute: number; side: number }[] = [];
  /** The toss: the side that did not start the match starts the second half. */
  const starts = Math.floor((events[0]?.t ?? 0) * 1e4) % 2;
  const extra = () => wait[acts.length] ?? 0, /** Time the man on the ball keeps it longer, because the next man is not there yet. */ later = () => wait[acts.length + 1] ?? 0, /** How much longer the ball to the man who strikes it first time hangs in the air, because he has that far to run: kept under a negative number. */ hang = (base: number) => Math.min(wait[-acts.length - 1] ?? 0, base * 0.55);
  /** Ball on the ground, a man comes up to it and strikes it towards `next`. */
  const strike = (who: number, spot: V2, next: V2, from: number, out: Act["out"], run = 2.7) => { const d = towards(spot, next), t = from + extra() + later(); return act({ who, recv: t, free: t + 0.62 + run * 0.12 + (run > 3.5 ? 0.3 : 0), from: plus(spot, d, -run), to: plus(spot, d, -BOOT), by: "still", out }); };
  /** The whistle goes after this save: he keeps hold of the ball, or it runs away from his gloves. */
  const lastSave = (b: Scene) => { if (!b.saved || b.goal) return; const def = 1 - b.side, dir = def ? 1 : -1, a = { x: dir * 51.3, z: b.mouth.z };
    if (b.caught) act({ who: def * 11, recv: b.arrives, free: b.arrives + 1.3 + (b.gk ? upAfter(b.gk.kind, true, b.mouth.y) : 1.3), from: a, to: { x: dir * 47.5, z: b.mouth.z * 0.7 }, by: "hands", out: "none" }); else act({ who: def * 11, recv: b.arrives, free: b.arrives, from: a, to: a, by: "gloves", out: "loose", land: { x: dir * 41, z: (b.mouth.z >= 0 ? 1 : -1) * 19 }, angle: 0.3 }); };
  const kickOff = (side: number, t: number, nextTo: V2): Act => { // forward to midfielder, who looks for the first man of the next move
    act({ who: -1, recv: t - 2.2, free: t - 2.2, from: { x: 0, z: 0 }, to: { x: 0, z: 0 }, by: "new", out: "none" }); const back = world(side, 40.5, 34 + (rand() - 0.5) * 8), first = line(side, "F", 34)[0]!, k = strike(side * 11 + first, { x: 0, z: 0 }, back, t, "pass", 0.9); lined.push({ from: k.free - 9.4 - (wait[acts.length - 1] ?? 0), until: k.free + 0.2, side });
    const recv = k.free + passTime(gapOf(k.to, back)), d = towards(back, nextTo); return act({ who: side * 11 + line(side, "M", 34).find((i) => i !== first)!, recv, free: recv + 0.9 + later(), from: back, to: plus(back, d, 1.8), by: "feet", out: "pass" });
  };

  type Sight = (team: number, bx: number, by: number) => { mates: Link[]; foes: Link[] }; type Job = (typeof pool)[number];
  const settledAt = (n: number) => Math.round(n * 100) / 100, two = (q: [number, number]): [number, number] => [settledAt(q[0]), settledAt(q[1])], link = (m: Link): Link => ({ i: m.i, x: settledAt(m.x), y: settledAt(m.y) });
  /** The same way for the page as for the machine that found it: rounded once, here. */
  const packed = (legs: Leg<Job>[], last: [number, number], spots: [number, number, number][], takes: Spell[]): Made => ({ takes: takes.map((m, i) => ({ s: settledAt(m.s), from: two([m.from[0] - spots[i]![1], m.from[1] - spots[i]![2]]), bend: settledAt(m.bend), once: m.once })), legs: legs.map((l) => ({ team: l.team, w: l.w, work: pool.indexOf(l.work), men: l.men.map(link), at: two(l.at), lurk: two(l.lurk), knock: two(l.knock), hold: two(l.hold), go: two(l.go), meant: l.meant && link(l.meant), spells: l.spells.map((q) => ({ s: settledAt(q.s), from: two(q.from), bend: settledAt(q.bend), once: q.once })) })), last: two(last), spots: spots.map((q) => [q[0], settledAt(q[1]), settledAt(q[2])]) });
  for (const [k, m] of story.made) for (const l of m.legs) pool[l.work]!.used = k;
  const giftOf = (team: number, i: number): Trait => story.traits[crewed[team]![i]!] ?? CALM, takesOf = (team: number, i: number) => story.takes.find((q) => q.side === team && q.player === crewed[team]![i]), /** His side looks for some men more than for others, and for a man who takes others on today. */ liking = (team: number) => (i: number) => sought(giftOf(team, i)) + 0.22 * Math.min(3, takesOf(team, i)?.won ?? 0), stopped = new Map<string, number>(),
    /** Tries of his that the forecast says are stopped, and that nobody has stopped yet. */ failing = (team: number, i: number) => { const q = takesOf(team, i); return q ? q.tried - q.won - (stopped.get(`${team}:${q.player}`) ?? 0) : 0; },
    /** The spell in which he goes at a man: a longer way with the ball, ending where it would have ended. */ goesAt = (k: number, m: Spell, x: number, y: number, keep: number): Spell => { const B = story.past[k]; return B ? { ...m, ...ghost(B, m.from, [x, y], keep) } : m; };
  /** How the ball changes sides between two scenes. It ends with the side that has the next scene, so their number depends on who starts. */
  const fight = (K: number, ev: Ev, before: Scene | undefined, starts0: 0 | 1, side: 0 | 1, quick: boolean, used: ReadonlySet<number>, sight: Sight, ax: number): Leg<Job>[] => {
    const roll = mulberry(K * 104729 + 17 + (story.tries.get(K) ?? 0) * 7727), all = pool.length, done = pool.filter((w) => w.used >= 0 && w.used < K).length, due = (all * Math.min(1, (ev.t + 4) / 90)) - done, odd = starts0 === side ? 0 : 1, most = quick ? 1 : 3; let n = odd; while (n + 2 <= most && due - n > 0.6) n += 2;
    const lying = before?.foul?.victim ?? -1; for (; n > 0; n -= 2) for (let go = 0; go < 48; go++) { // looked for again and again: every try is another way the ball could travel
      const legs: Leg<Job>[] = [], taken: typeof pool = []; let team = starts0, first: Link | null = null, from: [number, number] | null = null;
      const r0 = !before || kindOfHalf(ev, before) ? world(starts0, 40.5, 34) : before.stop ? before.stop.spot : before.goal ? world(starts0, 40.5, 34) : before.saved ? (before.caught ? { x: (starts0 ? 1 : -1) * 46.5, z: before.mouth.z * 0.7 } : { x: (starts0 ? 1 : -1) * 41, z: Math.sign(before.mouth.z || 1) * 18 }) : { x: (starts0 ? 1 : -1) * 47.1, z: Math.sign(before.mouth.z || 1) * 5.5 };
      for (let j = 0; j < n; j++) {
        const foe = (1 - team) as 0 | 1, last = j === n - 1, bar = (i: number) => foe * 11 + i === lying || fresh.has(foe * 11 + i) || off.has(foe * 11 + i) || (last && used.has(i));
        const next = (me: Link | { x: number; y: number }, i: number, far: number, tooFar = 27): Link | null => { const v = sight(team, me.x, me.y), l = v.mates.filter((m) => m.i !== i && m.i && team * 11 + m.i !== lying && !fresh.has(team * 11 + m.i) && len(m.x - me.x, m.y - me.y) > far && len(m.x - me.x, m.y - me.y) < tooFar && !(i >= 0 && shut.has(`${K}:${team * 11 + i}>${team * 11 + m.i}`))); const owed = v.foes.filter((f) => f.i && !bar(f.i) && pool.some((w) => w.used < 0 && !taken.includes(w) && w.side === foe && w.player === crewed[foe]![f.i])); return l.length ? l[draw(l.map((m) => looks(me, m, v.foes) + liking(team)(m.i) + (go > 5 ? 4 * Math.max(0, ...owed.map((f) => 1 - len(f.x - m.x, f.y - m.y) / 16)) : 0)), roll())]! : null; };
        if (!first) { const x = along(team, r0.x), y = team ? 34 - r0.z : r0.z + 34; first = next({ x, y }, -1, before?.stop ? 6 : 12, 44); if (!first) break; first = { ...first, x: clamp(first.x, 8, 88), y: clamp(first.y, 4, 64) }; }
        const men: Link[] = [first]; for (let k = Math.floor(roll() * (go > 12 ? 4.2 : j ? 2 : 2.6)); k > 0; k--) { const m = next(men.at(-1)!, men.at(-1)!.i, 7); if (!m || men.some((q) => q.i === m.i)) break; men.push({ ...m, x: clamp(m.x, 6, 92), y: clamp(m.y, 3, 65) }); }
        const me = men.at(-1)!, v = sight(team, me.x, me.y), can = (i: number, kind: Work["kind"]) => pool.find((w) => w.used < 0 && !taken.includes(w) && w.side === foe && w.kind === kind && crewed[foe]![i] === w.player), found: { u: number; leg: Leg<Job> }[] = [];
        /** Men with the most still to do come first, or they would run out of match. */
        const owes = (w: (typeof pool)[number]) => Math.min(2.4, 0.55 * pool.filter((q) => q.used < 0 && !taken.includes(q) && q.side === w.side && q.player === w.player).length);
        /** Not too far from where the next scene needs the ball, for the side that has just won it. */
        const fits = (x: number) => (last ? -Math.max(0, Math.abs(105 - x - (ax - 24)) - 16) * 0.06 : 0);
        const room = (x: number, y: number): [number, number] => { let best: [number, number] = [x - 3, y], d0 = -1; for (const a of [0, 0.6, -0.6, 1.1, -1.1]) { const q: [number, number] = [clamp(x - Math.cos(a) * 3.6, 4, 101), clamp(y + Math.sin(a) * 3.6, 3, 65)], d = Math.min(9, ...v.mates.map((m) => len(m.x - q[0], m.y - q[1]))) - Math.abs(a); if (d > d0) { d0 = d; best = q; } } return best; }, mirror = (q: [number, number]): [number, number] => [105 - q[0], 68 - q[1]];
        for (const w of v.foes) {
          if (!w.i || bar(w.i)) continue; const cut = can(w.i, "cut"), tackle = can(w.i, "tackle");
          if (cut) for (const c of v.mates) { // a pass he can read: near enough to its line, and with the time to get there once it is struck
            if (c.i === me.i || !c.i) continue; const dx = c.x - me.x, dy = c.y - me.y, d = len(dx, dy); if (d < 9 || d > 32) continue; const ux = dx / d, uy = dy / d, a = (w.x - me.x) * ux + (w.y - me.y) * uy, b = (w.x - me.x) * -uy + (w.y - me.y) * ux, s = clamp(a, 6, d - 1.1), miss = Math.abs(a - s) + Math.abs(b), can0 = 0.9 + Math.max(0, passTime(s) - 0.35) * 2.6; if (s > 28 || miss > can0 + (go > 8 ? 7.5 : 3.5)) continue;
            const o = Math.min(can0, Math.max(1.5, Math.abs(b))) * (b >= 0 ? 1 : -1), at: [number, number] = [clamp(me.x + ux * s, 3, 102), clamp(me.y + uy * s, 2.5, 65.5)], back = Math.max(0, miss - can0) /* metres he has to have crept nearer before */, u = looks(me, c, v.foes.filter((q) => q.i !== w.i)) * 0.7 - back * 0.5 - Math.abs(Math.abs(o) - 1.8) * 0.15 + fits(at[0]) + owes(cut), hold = at;
            found.push({ u, leg: { team, men, spells: [], work: cut, w: w.i, at, lurk: [clamp(at[0] - uy * o + ux * 0.8, 2, 103), clamp(at[1] + ux * o + uy * 0.8, 1.5, 66.5)], meant: c, knock: at, hold: mirror(hold), go: mirror(room(...at)) } }); }
          if (tackle) { const d = len(w.x - me.x, w.y - me.y); if (d < 2.2 || d > (go > 8 ? 21 : 14)) continue; // he goes to meet the man on the ball, who tries to get past him
            const ux = (w.x - me.x) / d, uy = (w.y - me.y) / d, dirx = 0.8 + ux * 0.9, diry = uy * 0.9 - (me.y - 34) * 0.006, dl = len(dirx, diry) || 1, run = clamp(d * 0.5, 2.4, 7), at: [number, number] = [clamp(me.x + (dirx / dl) * run, 4, 100), clamp(me.y + (diry / dl) * run, 3, 65)], turn = roll() < 0.5 ? 1 : -1, kx = -(dirx / dl) * 0.72 - (diry / dl) * 0.75 * turn, ky = -(diry / dl) * 0.72 + (dirx / dl) * 0.75 * turn, knock: [number, number] = [clamp(at[0] + kx * 2.9, 3, 102), clamp(at[1] + ky * 2.9, 2.5, 65.5)];
            found.push({ u: 0.4 - Math.abs(d - 6) * 0.22 + fits(at[0]) + owes(tackle) + (failing(team, me.i) > 0 ? 0.8 : 0), leg: { team, men, spells: [], work: tackle, w: w.i, at, lurk: at, meant: null, knock, hold: mirror(knock), go: mirror(room(...knock)) } }); }
        }
        if (!found.length) break; found.sort((a, b) => b.u - a.u); const leg = found.slice(0, 8)[draw(found.slice(0, 8).map((f) => f.u * 1.6), roll())]!.leg; taken.push(leg.work);
        leg.spells = men.map((m, i): Spell => { const nx = men[i + 1], end = i === men.length - 1, tackled = end && leg.work.kind === "tackle", to = nx ? [nx.x, nx.y] : leg.at, q = carryOn(slots(team)[m.i]!.role, m.x, m.y, to[0]!, to[1]!, false, roll, giftOf(team, m.i).carry, sight(team, m.x, m.y).foes);
          if (!i && from) { q.from = from; q.once = false; q.bend = 0; q.s = Math.max(0.6, len(m.x - from[0], m.y - from[1]) / 4.4 + 0.3); } else if (q.once && (!i || end)) { q.once = false; q.s = 0.62; q.from = [clamp(m.x - 1.1, 2, 103), m.y]; } if (tackled) { if (i || !from) q.from = [m.x, m.y]; q.bend = 0; q.s = Math.max(0.75, len(leg.at[0] - q.from[0], leg.at[1] - q.from[1]) / 4.2 + 0.25); } q.s = Math.min(q.s, 2.2); return q; });
        legs.push(leg); from = leg.hold; first = { i: leg.w, x: leg.go[0], y: leg.go[1] }; team = foe;
      }
      if (legs.length === n) { for (const l of legs) l.work.used = K; return legs; }
    }
    return [];
  };
  const kindOfHalf = (ev: Ev, before: Scene) => ev.t >= 45 && before.ev.t < 45;
  /** Plays one of those out: his side passes it along, and then it is gone. What comes next is the winner's first spell. */
  const contest = (leg: Leg, lift: ReadonlySet<number>) => {
    const { team } = leg, work = pool[leg.work]!, foe = 1 - team, W = (q: [number, number]) => world(team, ...q);
    leg.men.forEach((m, i) => {
      const prev = acts.at(-1)!, end = i === leg.men.length - 1, tackled = end && work.kind === "tackle", keep = later(), able = !tackled && !(i === 0 && (prev.who === team * 11 + m.i || prev.tackle || lurking)), q = able ? goesAt(acts.length, leg.spells[i]!, m.x, m.y, keep) : leg.spells[i]!, B = able ? story.past[acts.length] : undefined; let from = q.from; const to: [number, number] = tackled ? leg.at : [m.x, m.y];
      if (!B && keep > 0.3 && !(i === 0 && prev.who === team * 11 + m.i)) { const dx = from[0] - to[0], dy = from[1] - to[1], l = len(dx, dy), far = Math.min(l + keep * 3, 12), ux = l > 0.4 ? dx / l : -1, uy = l > 0.4 ? dy / l : 0; from = [clamp(to[0] + ux * far, 3, 102), clamp(to[1] + uy * far, 2, 66)]; }
      const mine = prev.who >= 0 && (prev.who < 11 ? 0 : 1) === team, a = q.once ? W(to) : W(from), span = gapOf(prev.to, a); if (prev.by !== "hands" && prev.out !== "lost" && !prev.tackle) prev.out = mine ? (span > 34 || (span > 13 && lift.has(acts.length - 1)) || (prev.by === "still" && span > 27) ? "high" : "pass") : "pass"; const once = q.once && keep < 0.05 && prev.out === "pass";
      const recv = prev.free + passTime(span, prev.out === "throw" || prev.out === "punt" || prev.out === "high") * (prev.out === "throw" ? 0.86 : 1), goes = end ? W(leg.at) : W(leg.spells[i + 1]!.from);
      if (once) act({ who: team * 11 + m.i, recv, free: recv, from: W(to), to: W(to), by: "touch", how: "foot", out: "pass", y: R, run: towards(W(to), goes), pace: 1.8 });
      else act({ who: team * 11 + m.i, recv, free: recv + Math.max(0.55, q.s) + keep, from: a, to: W(to), bend: q.bend, by: "feet", out: tackled ? "lost" : "pass", able, past: B });
      if (end && leg.meant) acts.at(-1)!.meant = { who: team * 11 + leg.meant.i, at: world(team, leg.meant.x, leg.meant.y) };
    });
    const last = acts.at(-1)!;
    if (work.kind === "tackle") { const d = towards(last.from, last.to), t = last.free + 0.1, spot = plus(last.to, d, BOOT + 0.62); act({ who: foe * 11 + leg.w, recv: t, free: t, from: spot, to: spot, by: "touch", how: "foot", out: "pass", y: R, run: { x: -d.x, z: -d.z }, pace: 2.4, tackle: true }); }
    else lurking = { who: foe * 11 + leg.w, at: W(leg.lurk) };
    duels.push({ side: work.side, player: work.player, kind: work.kind, counted: work.counted, act: work.kind === "tackle" ? acts.length - 1 : acts.length, i: foe * 11 + leg.w, t: 0, ...(work.kind === "tackle" ? { foe: team * 11 + leg.men.at(-1)!.i, stopped: failing(team, leg.men.at(-1)!.i) > 0 ? crewed[team]![leg.men.at(-1)!.i] : undefined } : {}) });
    { const d = duels.at(-1)!; if (d.stopped) { const key = `${team}:${d.stopped}`; stopped.set(key, (stopped.get(key) ?? 0) + 1); } }
  };

  for (const ev of shots) {
    const K = scenes.length, before = scenes[K - 1], evSide = ev.side === "home" ? 0 : 1; rand = mulberry(20261226 + K * 6151); firsts.push(acts.length); /* every scene has its own luck: drawing one anew leaves the others alone */ form(ev.t, before ? before.end : 0);
    /* Substitutions wait for the next stop in play. The break is not filmed, and a man who is needed at once is already on. */
    const half = ev.t >= 45 && (!before || before.ev.t < 45); let hold = 0; fresh.clear(); while (subs[due] && subs[due]!.t <= ev.t) queue.push(subs[due++]!);
    if (queue.length) {
      const stopped = !!before && (before.goal || !!before.stop || !before.saved), t0 = before?.end ?? 0; let n = 0;
      for (const q of queue.splice(0)) {
        const pause = half ? q.t <= 46.01 : q.t >= 45 && q.t <= 46.01; if (stopped && !pause && !half) { if (change(q, t0, t0 + 8.6 + n * 0.45, true)) n++; }
        else if (pause || [ev.player, ev.assist, ev.victim].includes(q.on)) change(q, t0, t0, false); else queue.push(q);
      }
      if (n) hold = 9 + n * 0.45;
    }
    /** A goal that is taken away again, a penalty or a red card taken back. */
    const lone = ev.type === "var", struck = ev.decision === "goal struck off" || !!ev.goal_struck_off, late = ev.type === "offside", card = isCard(ev) || (lone && !struck), back2 = lone && ev.check === "penalty";
    const guilty = back2 ? 1 - evSide : evSide, side = (card ? 1 - guilty : evSide) as 0 | 1, def = (1 - side) as 0 | 1, goal = ev.type === "goal" || struck, flat = late && !struck;
    const slotFor = (player: string, not: number, y: number, team: number = side) => {
      const known = crewed[team]!.indexOf(player); if (known > 0 && known !== not && !off.has(team * 11 + known)) return known;
      const role = (place.get(player) ?? "Midfielder")[0]!; return line(team, role, y).find((i) => i !== not) ?? on11(team).find((i) => i !== not)!;
    };
    const kind = flat ? "offside" : card ? "foul" : ev.origin ?? "open play", dead = kind === "corner" || kind === "free kick cross" || kind === "direct free kick" || kind === "penalty", straight = kind === "direct free kick" || kind === "penalty";
    const own = ev.type === "goal" && ev.own_goal === true;
    const how: How = card || straight || late ? "foot" : own ? (ev.contact === "header" ? "head" : "foot") : ev.technique === "overhead kick" ? "flip" : ev.technique === "diving header" ? "dive" : ev.contact === "header" ? "head" : "foot";
    const culprit = card ? (back2 ? line(guilty, "D", 34)[Math.floor(rand() * 2)]! : slotFor(ev.player, 0, 34, guilty)) : -1, home = card ? slots(guilty)[culprit]! : null; // fouls happen where the man who commits them plays
    const rx = back2 ? 92 + rand() * 6 : lone ? 92 + rand() * 5 : late ? clamp(ev.x!, 60, 99) : ev.x, ry = back2 || lone ? 34 + (rand() - 0.5) * 20 : ev.y, near0 = struck && rx !== undefined;
    const X = kind === "penalty" ? 94 : own ? clamp(rx ?? 99, 96, 102.5) /* nobody heads it into his own net from forty metres */ : near0 ? clamp(rx!, 89, 98) : rx ?? clamp(105 - home!.x - 8 + rand() * 14, 38, 84), Y = kind === "penalty" ? 34 : own ? 34 + clamp((ry ?? 34) - 34, -9, 9) : near0 ? 34 + clamp(ry! - 34, -13, 13) * 0.8 : ry ?? clamp(68 - home!.y + (rand() - 0.5) * 12, 6, 62), shooter = own ? line(side, "F", Y)[0]! : back2 ? slotFor(ev.player, 0, Y) : card ? (ev.victim ? slotFor(ev.victim, 0, Y) : line(side, "MF", Y)[Math.floor(rand() * 2)]!) : slotFor(ev.player, -1, Y);
    /** The defender who puts it into his own net. */ const loser = own ? def * 11 + slotFor(ev.player, 0, 68 - Y, def) : -1;
    const flank = Y > 34 ? 1 : -1, wide = rand() < 0.5 ? flank : -flank, cross = !dead && !card && (own || how !== "foot"), /** The keeper himself plays the long ball that makes the chance. */ long = !dead && !card && !struck && !late && how === "foot" && !!ev.assist && place.get(ev.assist) === "Goalkeeper"; // a ball for the head comes from the wing
    let ax = long ? clamp(X - 62, 10, 30) : cross ? clamp(86 + rand() * 11, X - 12, 98) : late ? clamp(X - 15 - rand() * 11, 40, 88) : clamp(X - 7 - rand() * 12, 40, 99), ay = long ? 34 + wide * 3 : cross ? 34 + wide * (19 + rand() * 7) : late ? clamp(Y + wide * (3 + rand() * 9), 8, 60) : clamp(Y + wide * (12 + rand() * 12), 5, 63);
    /** A goal struck off because the ball had been out: the last pass was met beyond the touchline. */
    const over0 = struck && !dead && ev.reason === "ball out of play", outAt = (x: number) => world(side, x - 3.2, 34 + wide * 34.3);
    const assister = long ? 0 : ev.assist ? slotFor(ev.assist, shooter, ay) : line(side, "M", dead ? 34 + wide * 20 : ay).find((i) => i !== shooter) ?? on11(side).find((i) => i !== shooter)!, used = new Set([shooter, assister]);
    const pick = (list: number[]) => { let free = list.filter((i) => !used.has(i) && !off.has(side * 11 + i)); const settled = free.filter((i) => !fresh.has(side * 11 + i)); if (settled.length) free = settled; if (!free.length) free = on11(side).filter((i) => !used.has(i)); const i = free[Math.floor(rand() * free.length)]!; used.add(i); return i; };
    /* where a dead ball lies: the corner arc, the place of the free kick, the penalty spot */
    const lies = kind === "corner" ? [104.5, 34 + wide * 33.5] : kind === "free kick cross" ? [clamp(74 + rand() * 14, 70, X + 4), 34 + wide * (14 + rand() * 12)] : [X, Y];
    /* where both sides stand when the ball is at a place, in this side's measure: the drawing the walk keeps them to */
    const snaps = story.memory.get(K) ?? [], wideOf = (v: number) => clamp(34 + (v - 34) * WIDE, 2, 66);
    /** Where he ought to stand for this place of the ball, or, near a place where the ball has been, where he really stood. */
    const seenAt = (team: number, foe: boolean, i: number, bx: number, by: number, near: [Snap, number][], sum: number): Link => {
      const t = foe ? 1 - team : team, put = (x: number, y: number): [number, number] => { const g = foe ? stand(slots(t)[i]!, 0, 105 - x, 68 - y) : stand(slots(t)[i]!, 1, x, y); return foe ? [105 - g.x, 68 - wideOf(g.y)] : [g.x, wideOf(g.y)]; }, [x, y] = put(bx, by), trust = sum / (sum + 0.3); let dx = 0, dy = 0, vx = 0, vy = 0;
      for (const [q, w] of near) { const o = put(q.x, q.y), j = (foe ? 44 : 0) + i * 4; dx += w * (q.at[j]! - o[0]); dy += w * (q.at[j + 1]! - o[1]); vx += w * q.at[j + 2]!; vy += w * q.at[j + 3]!; } if (!sum) sum = 1;
      const px = x + (dx / sum) * trust, py = y + (dy / sum) * trust; if (foe) return { i, x: px, y: py, vx: (vx / sum) * trust, vy: (vy / sum) * trust, keeper: !i }; const d = len(bx - px, by - py), k = (clamp((d - 11) * 0.3, 0, 5.5) / Math.max(1, d)) * (1 - trust); /* whoever wants the ball comes a few steps to meet it */ return { i, x: px + (bx - px) * k, y: py + (by - py) * k, vx: (vx / sum) * trust, vy: (vy / sum) * trust, keeper: !i };
    };
    const sight = (team: number, bx: number, by: number) => { const near = snaps.flatMap((q): [Snap, number][] => { if (q.team !== team) return []; const w = Math.exp(-((bx - q.x) ** 2 + (by - q.y) ** 2) / 98); return w > 0.02 ? [[q, w]] : []; }), sum = near.reduce((a, q) => a + q[1], 0); return { mates: on11(team).map((i) => seenAt(team, false, i, bx, by, near, sum)), foes: on11(1 - team).map((i) => seenAt(team, true, i, bx, by, near, sum)) }; };
    const around = (bx: number, by: number) => sight(side, bx, by);
    const b0 = pick(line(side, "D")), bx = 34 + rand() * 10 + clamp((dead ? lies[0]! : ax) - 78, 0, 14) * 0.7, by0 = 16 + rand() * 36, stands = around(bx, by0).mates.find((m) => m.i === b0), back: [number, number, number] = [b0, stands ? clamp(mixv(stands.x, bx, 0.5), 24, 54) : bx, stands ? clamp(stands.y, 8, 60) : by0];
    /** A chance straight after another one leaves no time for a long move. */
    const quick = !!before && ev.t - before.ev.t < 0.7;
    /* between the scenes the ball is fought for: both sides lose it, to the men the forecast says win it back */
    const restarts = (!before ? starts : half ? 1 - starts : before.stop ? before.stop.side : 1 - before.side) as 0 | 1; used.delete(b0); const had = story.made.get(K), drawn = had ? [] : fight(K, ev, before, restarts, side, quick, used, sight, ax), won = had ? had.legs.at(-1) : drawn.at(-1);
    if (!won) used.add(b0); else { used.add(won.w); back[0] = won.w; back[1] = won.go[0]; back[2] = won.go[1]; }
    if (!dead && !cross && !over0 && !long) { // of a few places he could give the last pass from, the one a real player would find it easiest from
      const near = around(X - 10, ay).mates.find((m) => m.i === assister); let best = -1e9, at: [number, number] = [ax, ay]; for (let k = 0; k < 14; k++) { const x = k ? clamp(X - 5 - rand() * 15, 40, 99) : ax, y = k ? clamp(Y + (rand() - 0.5) * 48, 5, 63) : ay; if (late && x > X - 8) continue; const u = looks({ x, y }, { x: X, y: Y }, around(x, y).foes) - (near ? len(near.x - x, near.y - y) * 0.05 : 0); if (u > best) { best = u; at = [x, y]; } } [ax, ay] = at; } if (had) [ax, ay] = had.last;
    const last: [number, number, number] = dead ? (kind === "corner" ? [pick(line(side, "DF", 34 + wide * 25).slice(0, 3)), 91 + rand() * 3, 34 + wide * (23 + rand() * 4)] : [pick(line(side, "FM")), clamp(lies[0]! - 1.2, 40, 94), lies[1]! + (lies[1]! > 34 ? 0.8 : -0.8)]) : [assister, over0 ? clamp(ax, 80, 99) : ax, over0 ? 34 + wide * 33 : ay];
    const middle = had ? [] : route({ i: back[0], x: back[1], y: back[2] }, { i: last[0], x: last[1], y: last[2] }, quick ? 2 : won ? 4 : 5, around, (i) => i === shooter || fresh.has(side * 11 + i), (a, b) => shut.has(`${K}:${side * 11 + a}>${side * 11 + b}`), mulberry(K * 7919 + Math.floor(ev.t * 1000) + (story.tries.get(K) ?? 0) * 6007), liking(side)).map((m): [number, number, number] => [m.i, m.x, m.y]);
    let spots = (dead ? [back, ...middle, last] : [back, ...middle, last, [shooter, X, Y]]).map((q) => [...q] as [number, number, number]);
    if (!had) for (let i = spots.length - 2; i > (won ? 1 : 0); i--) { const a = spots[i - 1]!, b = spots[i]!, d = len(b[1] - a[1], b[2] - a[2]); if (d > 29) { a[1] = b[1] - ((b[1] - a[1]) / d) * 29; a[2] = b[2] - ((b[2] - a[2]) / d) * 29; } }
    // Won far from where the move ends: the men in between carry it there, nobody hits it seventy metres.
    if (!had && (won || dead)) for (let i = 0; i < spots.length - (dead ? 1 : 2) && spots.length < 9; i++) { const a = spots[i]!, z = spots[i + 1]!, d = len(z[1] - a[1], z[2] - a[2]); if (d <= 33) continue;
      const u = clamp(d / 2, 16, 24) / d, x = mixv(a[1], z[1], u), y = mixv(a[2], z[2], u), v = around(x, y), free = v.mates.filter((m) => m.i && m.i !== shooter && !fresh.has(side * 11 + m.i) && !spots.some((q) => q[0] === m.i)); if (!free.length) break;
      const m = free.reduce((p, q) => (len(q.x - x, q.y - y) < len(p.x - x, p.y - y) ? q : p)), k = len(m.x - x, m.y - y), w = Math.min(1, 7 / Math.max(0.1, k)); spots.splice(i + 1, 0, [m.i, clamp(mixv(x, m.x, w), 4, 101), clamp(mixv(y, m.y, w), 3, 65)]); }
    const way = had ?? packed(drawn, [ax, ay], spots, spots.map(([slot, x, y], i) => { const nx = spots[i + 1]; return carryOn(slots(side)[slot]!.role, x, y, nx ? nx[1] : 105, nx ? nx[2] : 34, i >= spots.length - 2, mulberry(K * 3571 + i * 97 + (story.tries.get(K) ?? 0) * 4099), giftOf(side, slot).carry, around(x, y).foes); })), legs = way.legs; if (!had) story.made.set(K, way); spots = way.spots.map((q) => [...q]); if (!dead) { const q = spots.at(-1)!; q[1] = X; q[2] = Y; } [ax, ay] = way.last;
    spots.forEach((q, i) => { const o = aside[`${K}:${i}`]; if (o && i < spots.length - 1) { q[1] = clamp(q[1] + o[0], 4, 101); q[2] = clamp(q[2] + o[1], 3, 65); } });
    if (!won && before?.stop && before.stop.side !== side) { // whoever picks off the free kick stood ten yards from it
      const q = spots[0]!, o = before.stop.spot, a = world(side, q[1], q[2]); if (gapOf(o, a) < 14) { const u = gapOf(o, a) > 0.5 ? towards(o, a) : { x: side ? 1 : -1, z: 0 }, b = plus(o, u, 14); q[1] = clamp(along(side, b.x), 6, 96); q[2] = clamp(side ? 34 - b.z : b.z + 34, 4, 64); }
    }
    /** Where the ball goes from the restart, and which side is waiting for it there. */
    const lead = legs[0], openSide = lead ? lead.team : side, opening = lead ? world(lead.team, ...lead.spells[0]!.from) : world(side, spots[0]![1], spots[0]![2]), openMen = lead ? lead.men.map((m) => m.i) : [spots[0]![0], spots[1]![0]], mark = acts.length;

    /* how the ball gets from the last scene to this one */
    if (!before && !half) { kickOff(starts, 3, opening); kicks.push({ at: acts.at(-2)!.free, minute: 0, side: starts }); }
    else if (half) { if (before) lastSave(before); if (!before) { kickOff(starts, 3, world(starts, 40, 34)); kicks.push({ at: acts.at(-2)!.free, minute: 0, side: starts }); } kickOff(1 - starts, (before ? before.end + hold : acts.at(-1)!.free) + 9.2, opening); kicks.push({ at: acts.at(-2)!.free, minute: 45, side: 1 - starts }); }
    else if (before) {
      const def = 1 - before.side, keeper = def * 11, dir = def ? 1 : -1, own = def === openSide;
      /** The long ball that opens play: straight to the next man, or won by a midfielder of the other side on the way. */
      const release = (q: Act, spot: V2) => { const far = gapOf(spot, opening); if (far <= (q.out === "throw" ? 33 : 46)) { q.out = q.out === "throw" || q.out === "punt" ? q.out : far > 24 ? "high" : "pass"; return; } if (q.out === "throw") q.out = "punt"; else if (q.out !== "punt") q.out = "high";
        const u = towards(spot, opening), at = plus(spot, u, clamp(far - 14, 34, 45)), who = openSide * 11 + nearest(openSide, "M", at, (i) => openMen.includes(i)), d = towards(at, opening), t = q.free + passTime(gapOf(spot, at), true); act({ who, recv: t, free: t + 0.75 + later(), from: at, to: plus(at, d, 1.5), by: "feet", out: "pass" }); };
      if (before.stop) { // a free kick, once the man is up again or the flag is down
        const { side: takes, spot } = before.stop, who = takes * 11 + nearest(takes, "DM", spot, (i) => takes * 11 + i === before.foul?.victim || fresh.has(takes * 11 + i) || (takes === openSide && i === openMen[0]));
        if (before.goal) act({ who: -1, recv: before.end + 0.6, free: before.end + 0.6, from: spot, to: spot, by: "new", out: "none" }); // the ball is fetched out of the net and put down
        release(strike(who, spot, opening, before.end + hold + (before.goal ? 3.2 : 0.9), "pass"), spot);
      } else if (before.goal) kickOff(def, before.end + hold + 7.6, opening);
      else if (before.saved && before.caught) { // he has it: a few steps, then a throw or a kick out of his hands
        const a = { x: dir * 51.3, z: before.mouth.z }, b = { x: dir * 46.5, z: before.mouth.z * 0.7 }, far = gapOf(b, opening), q = act({ who: keeper, recv: before.arrives, free: before.arrives + Math.max(3.3, 1.9 + (before.gk ? upAfter(before.gk.kind, true, before.mouth.y) : 1.4)) + later(), from: a, to: b, by: "hands", out: own && far <= 33 ? "throw" : "punt" }); release(q, b);
      } else if (before.saved) { // pushed wide; the nearest full back gets there first and clears it
        const s = before.mouth.z >= 0 ? 1 : -1, land = { x: dir * (39 + rand() * 4), z: s * (15 + rand() * 7) }, g = act({ who: keeper, recv: before.arrives, free: before.arrives, from: { x: dir * 51.3, z: before.mouth.z }, to: { x: dir * 51.3, z: before.mouth.z }, by: "gloves", out: "loose", land, angle: 0.3 }), t = g.free + 2.3 + extra(), at = fly(loose(before.mouth, land, 0.3), t - g.free), spot = { x: at.x, z: at.z }, d = towards(spot, opening);
        const who = def * 11 + nearest(def, "D", spot, (i) => own && i === openMen[0]); release(act({ who, recv: t, free: t + 0.6 + later(), from: spot, to: plus(spot, d, 1.6), by: "feet", out: "high" }), spot);
      } else { // gone out: a new ball is thrown in from behind the goal, and the keeper takes the goal kick
        const s = before.mouth.z >= 0 ? 1 : -1, spot = { x: dir * 47.1, z: s * 5.5 }, from: P3 = { x: dir * 57.9, y: 1.35, z: s * (10 + rand() * 4) }, t = before.arrives + 0.9, roll = settles(loose(from, spot, 0.5)); act({ who: -1, recv: t, free: t, from: { x: from.x, z: from.z }, to: { x: from.x, z: from.z }, by: "new", out: "loose", land: spot, angle: 0.5, y: from.y });
        release(strike(keeper, spot, opening, Math.max(t + roll, hold ? before.end + hold : 0), "high", 3.4), spot);
      }
    }
    void mark; const alive = acts.at(-1)!.free; for (const leg of legs) contest(leg, lift);
    /* the move itself */
    const can0 = (i: number) => !(over0 && i === spots.length - 2) && !(dead && i === spots.length - 1) && !(i === 0 && (legs.length > 0 || lurking)) && i < spots.length - (dead ? 0 : 1);
    const held = spots.map(([slot, x, y], i): Spell | null => { const nx = spots[i + 1]; if (!nx && !dead) return null; const o = way.takes[i]!, m: Spell = { ...o, from: [clamp(x + o.from[0], 2, 103), clamp(y + o.from[1], 1.6, 66.4)] }; if (over0 && i === spots.length - 2) { m.from = [x - 3.2, 34 + wide * 34.3]; m.s = Math.max(1, m.s); m.bend = 0; m.once = false; } if (dead && i === spots.length - 1 && m.once) { m.once = false; m.s = 0.6; m.from = [x - 1, y]; }
      /* the next man needs time: the one on the ball takes it forward meanwhile, he does not stand on it */
      const keep = wait[acts.length + i + 1] ?? 0; if (keep > 0.3 && !(over0 && i === spots.length - 2)) { if (m.once) { m.once = false; m.s = 0.55; } const dx = m.from[0] - x, dy = m.from[1] - y, l = len(dx, dy), far = Math.min(l + keep * 3, 14), ux = l > 0.4 ? dx / l : -1, uy = l > 0.4 ? dy / l : 0; m.from = [clamp(x + ux * far, 3, 102), clamp(y + uy * far, 2, 66)]; } return can0(i) ? goesAt(acts.length + i, m, x, y, keep) : m; }); const gained = legs.at(-1); if (gained && held[0]) { held[0].from = gained.hold; held[0].once = false; held[0].bend = 0; held[0].s = Math.max(0.62, len(spots[0]![1] - gained.hold[0], spots[0]![2] - gained.hold[1]) / 4.4 + 0.3); }
    /** A ball out of the air is brought down first; only one along the grass is passed on at once. */
    const settle = (m: Spell | null | undefined, x: number, y: number) => { if (m?.once) { m.once = false; m.s = 0.6; m.from = [x - 1, y]; } };
    /** Along the grass as long as the way is open; over the top when it is far, or when someone stands in between. In 4,522 real passes one in sixteen was high: 3% at 15 to 20 metres, 29% at 30 to 35, 57% beyond. */
    const lofted = (q: Act, span: number) => span > 34 || (span > 13 && lift.has(acts.indexOf(q)));
    const prev = acts.at(-1)!, one = held[0], first = spots[0]!; if (one && prev.by === "still" && (prev.who < 11 ? 0 : 1) !== side) { const [fx, fy] = one.from; for (let k = 1; k <= 10 && gapOf(prev.to, world(side, ...one.from)) < 11.5; k++) one.from = [mixv(fx, first[1], k / 10), mixv(fy, first[2], k / 10)]; } // ten yards from a free kick, also for the man who picks it off
    const comes = (): V2 => (one && !one.once ? world(side, ...one.from) : opening); let span = gapOf(prev.to, comes()); if (prev.by !== "hands") prev.out = (prev.who >= 0 && (prev.who < 11 ? 0 : 1) === side ? lofted(prev, span) : !prev.meant && span > 24) ? "high" : "pass"; if (prev.out !== "pass") { settle(one, first[1], first[2]); span = gapOf(prev.to, comes()); }
    let at = prev.free + passTime(span, prev.out === "throw" ? true : prev.out === "punt" || prev.out === "high") * (prev.out === "throw" ? 0.86 : 1); let start = at - 0.5, set: SetPiece | null = null, rival = -1, passed = -1;
    const volley = !card && !straight && !late && how === "foot" && (own || (ev.technique ?? "").includes("volley") || (dead && len(105 - X, 34 - Y) < 13)), target = world(side, X, Y), goalMid = world(side, 105, 34);
    /** One touch, in the air or on the bounce: a header, a volley, an overhead kick. */
    const meet = (t: number) => { const d = towards(target, goalMid); act({ who: own ? loser : side * 11 + shooter, ...(own ? { own } : {}), recv: t, free: t, from: target, to: target, by: "touch", how, out: "shot", y: how === "head" ? 2 + rand() * 0.22 : how === "flip" ? 1.5 + rand() * 0.15 : how === "dive" ? 0.95 + rand() * 0.15 : 0.32 + rand() * 0.2, run: how === "flip" ? { x: -d.x, z: -d.z } : d, pace: how === "head" ? 2.6 : how === "dive" ? 4.4 : how === "flip" ? 0.4 : 3 }); };
    moves.push({ from: acts.length, n: spots.length });
    spots.forEach(([slot, x, y], i) => {
      const final = !dead && i === spots.length - 1, next = spots[i + 1], lose = card || flat, carry = card ? 4.6 : flat ? 3.4 : late ? 2.6 : 0.9, recv = at, m = held[i];
      if (final) passed = acts.length - 1; if (final && (how !== "foot" || volley)) { meet(at); return; }
      const dx = 105 - x, dy = 34 - y, d = len(dx, dy) || 1, keep = later(), who = side * 11 + slot, to = world(side, x, y), once = !!m && m.once && keep < 0.05;
      const q = once ? act({ who, recv, free: recv, from: to, to, by: "touch", how: "foot", out: "pass", y: R, run: towards(to, next ? world(side, next[1], next[2]) : goalMid), pace: 1.7 })
        : act({ who, recv, free: recv + (m ? Math.max(0.55, m.s) + keep : (card ? 1.02 : flat ? 0.95 : late ? 0.8 : 0.42) + (final ? 0 : keep)), from: m ? world(side, ...m.from) : world(side, x - (dx / d) * carry, y - (dy / d) * carry), to, bend: m?.bend ?? 0, by: "feet", out: final ? (lose ? "loose" : "shot") : "pass", able: !!m && can0(i), past: m && can0(i) ? story.past[acts.length] : undefined });
      if (next) { const n = held[i + 1]; if (n?.once && lofted(q, gapOf(q.to, world(side, next[1], next[2])))) settle(n, next[1], next[2]); const e = len(105 - next[1], 34 - next[2]) || 1, air = !n && !dead && !card && (how !== "foot" || volley), goes = air ? world(side, X, Y) : n ? world(side, ...(n.once ? [next[1], next[2]] as [number, number] : n.from)) : world(side, next[1] - ((105 - next[1]) / e) * carry, next[2] - ((34 - next[2]) / e) * carry), span = gapOf(q.to, goes); q.out = air || lofted(q, span) ? "high" : "pass"; at = q.free + (air ? crossTime(span) + hang(crossTime(span)) : passTime(span, q.out === "high") + (n?.once ? hang(passTime(span, q.out === "high")) : 0)); }
    });
    if (dead) { // the ball goes out or is stopped, everyone takes his place, and only then is it struck
      const last = acts.at(-1)!, spot = world(side, lies[0]!, lies[1]!); let t: number;
      if (kind === "corner") { // his cross is blocked and runs behind; a new ball is put on the arc
        const to = towards(last.to, world(side, 97, 34)), at = plus(last.to, to, 2.5), who = def * 11 + nearest(def, "DM", at), hit = last.free + 0.19, land = world(side, 109.5, 34 + wide * (21 + rand() * 4)); last.out = "pass";
        act({ who, recv: hit, free: hit, from: at, to: at, by: "touch", how: "foot", out: "loose", y: 0.34, run: { x: -to.x, z: -to.z }, pace: 1.2, land, angle: 0.45 }); t = hit + 3.4;
        act({ who: -1, recv: t, free: t, from: spot, to: spot, by: "new", out: "none" });
      } else { last.out = "loose"; last.land = spot; last.angle = 0; t = last.free + settles(loose({ x: last.to.x, y: R, z: last.to.z }, spot, 0)); }
      const given = kind === "penalty" ? vars.find((v) => v.decision === "penalty given" && v.side === ev.side && v.t <= ev.t + 0.1 && ev.t - v.t < 5) : undefined; if (given) { const d = reviewTime(spot, true); checks.push({ about: "penalty", decision: "penalty given", side, player: ev.player, from: t + 0.6, until: t + 0.6 + d, scene: K, screen: true }); t += d + 1; }
      const taker = side * 11 + (straight ? shooter : assister), hitter = side * 11 + shooter, mates = ranked(side, UP, straight ? [taker] : [taker, hitter]), foes = own ? [loser, ...ranked(def, BACK, [loser])] : ranked(def, BACK, []), S = kind === "penalty" ? setPenalty(side, mates, foes) : straight ? setShot(side, X, Y, mates, foes) : setBox(side, kind === "corner", wide, X, Y, lies as [number, number], hitter, mates, foes); rival = own ? hitter : S.marker; if (own) { S.runs[loser] = world(side, X - 1, Y); S.runs[hitter] = world(side, X - 2.4, Y + (Y > 34 ? -1.4 : 1.4)); } // the defender gets there first
      const near = len(105 - X, 34 - Y) < 13, second = !straight && how === "foot" && !near, clear = second ? world(side, 96.5, 34 + wide * 2) : target, k = strike(taker, spot, straight ? goalMid : clear, t + (kind === "penalty" ? 7 : 6.4), straight ? "shot" : "high", kind === "penalty" ? 4.2 : straight ? 3.6 : 2.7);
      start = k.free - 4.2; set = { kind, from: t - 1.5, kick: k.free, until: k.free + (straight ? 0.9 : crossTime(gapOf(spot, clear)) + 0.3), spots: S.spots, runs: S.runs, wall: S.wall, toward: S.toward, runner: straight || own || kind === "corner" ? -1 : hitter };
      if (second) { // headed out to the edge of the box, where he meets it
        const T0 = crossTime(gapOf(spot, clear)), hit = k.free + T0 + hang(T0), who = S.first, d = towards(clear, target), from = plus(target, towards(target, goalMid), -0.9), t2 = hit + 0.42 + gapOf(clear, from) / 13;
        act({ who, recv: hit, free: hit, from: clear, to: clear, by: "touch", how: "head", out: "high", y: 2.05, run: d, pace: 1.6 }); act({ who: side * 11 + shooter, recv: t2, free: t2 + 0.42, from, to: target, by: "feet", out: "shot" }); set.runs[side * 11 + shooter] = null; set.until = hit + 0.2;
      } else if (!straight) { const T = crossTime(gapOf(spot, target)), more = hang(T); set.until += more; meet(k.free + T + more); }
    }
    ends.push(acts.length - 1);
    const final = acts.at(-1)!, shot = final.free, saved = !goal && !card && !flat && events.some((e) => e.type === "save" && e.side !== ev.side && e.t >= ev.t && e.t - ev.t < 0.12), toss = rand() < 0.5 ? 1 : -1, at0 = world(side, X, Y), hand = !goal && !saved && 105 - X < Math.abs(at0.z) * 1.4 ? Math.sign(at0.z) : toss, coin = rand(), lost = card || flat, A = !lost && ev.aim ? { z: (side ? -1 : 1) * ev.aim[0]!, y: ev.aim[1]! } : null, sgn = A ? Math.sign(A.z) || 1 : 1, caught = saved && coin < keeps(A ? A.y : 1, Math.max(0.2, shotTime(len(50.95 - Math.abs(final.to.x), (A ? A.z : 0) - final.to.z), 27)));
    /* where the shot goes: inside the frame, into the gloves, wide or over */
    const over = A ? !goal && !saved && A.y > 2.44 : !goal && !saved && rand() < 0.4, mz = A ? sgn * (goal ? clamp(Math.abs(A.z), 1.25, 3.48) : saved ? (caught ? Math.abs(A.z) : Math.min(3.2, Math.abs(A.z))) : over ? Math.abs(A.z) : Math.max(4.05, Math.abs(A.z))) : goal ? hand * (1.7 + rand() * 1.55) : saved ? hand * (caught ? rand() * 1.6 : 1.7 + rand() * 1.3) : over ? hand * rand() * 3.4 : hand * (4.4 + rand() * 4.2), my = A ? (goal ? clamp(A.y, kind === "direct free kick" ? 1.15 : R + 0.03, 2.28) : saved ? clamp(A.y, R, caught ? 2.1 : 2.3) : over ? Math.max(2.75, A.y) : Math.max(R + 0.03, A.y)) : goal ? (kind === "direct free kick" ? 1.15 + rand() * 0.95 : 0.25 + rand() * 1.75) : saved ? R + rand() * (caught ? 1.6 : 2.1) : over ? 2.95 + rand() * 1.5 : 0.3 + rand() * 2.6;
    const run = final.run ?? { x: final.to.x - final.from.x, z: final.to.z - final.from.z }, far = len(run.x, run.z) || 1;
    // A loose ball after a foul runs on a few metres; the man who commits it comes in from beside and a little behind.
    const m = card ? { x: clamp(final.to.x + (run.x / far) * 4.2 - (run.z / far) * hand * 2.2, -51, 51), z: clamp(final.to.z + (run.z / far) * 4.2 + (run.x / far) * hand * 2.2, -33, 33) } : flat ? { x: clamp(final.to.x + (run.x / far) * 2.6, -51, 51), z: clamp(final.to.z + (run.z / far) * 2.6, -33, 33) } : { x: (side ? -1 : 1) * (goal ? HALF_X : saved ? (kind === "penalty" ? 51.85 : 50.95) : HALF_X), z: mz };
    if (lost) { final.land = m; final.angle = 0; }
    const beside = { x: (-run.z / far) * hand * 0.72 - (run.x / far) * 0.2, z: (run.x / far) * hand * 0.72 - (run.z / far) * 0.2 }, zero = (): Man3 => ({ x: 0, z: 0, vx: 0, vz: 0 });
    const shown = ev.type === "yellow" ? "yellow" : ev.type === "red" || (lone && ev.check === "red card") ? "red" : null, foul = card ? { victim: side * 11 + shooter, offender: guilty * 11 + culprit, beside, red: ev.type === "red", card: shown as "yellow" | "red" | null, hit: zero(), by: zero() } : null;
    const cast = foul ? (back2 ? [{ i: foul.victim, name: ev.player }] : [{ i: foul.offender, name: ev.player }, ...(ev.victim ? [{ i: foul.victim, name: ev.victim }] : [])]) : [{ i: own ? loser : side * 11 + shooter, name: ev.player }, ...(ev.assist ? [{ i: side * 11 + assister, name: ev.assist }] : [])];
    const d = Math.max(1, gapOf(m, final.to) + (aside[`${K}:shot`]?.[0] ?? 0)) /* from where he really strikes it, once that is known */, pace = how === "head" || how === "dive" ? clamp(12.5 + d * 0.35, 13, 18) : how === "flip" ? 18 : clamp(15 + d * 1.15, 19, 30.5) * (0.82 + 0.36 * ((coin * 71.3) % 1)) /* real shots on target: 18 m/s from inside 12 m, 29 from 12 to 20, 27 from further out, on average over the way, and as many placed as struck with all he has */, arrives = on(shot + (lost ? 0.3 : kind === "direct free kick" ? overWall(world(side, X, Y), m, my, Math.max(0.2, shotTime(d, pace))) : Math.max(0.2, shotTime(d, pace))));
    /* The keeper's part: he waits behind the line of the ball, as near to it as the time lets him, and what he does then is what real keepers do for such a ball. For a goal he is late and a hand short. */
    const gk = ((): Block | null => {
      if (!(saved || goal) || lost) return null; const air = arrives - shot, from = final.to, deepX = kind === "penalty" ? 51.85 : 50.95, part = goal ? clamp((deepX - Math.abs(from.x)) / Math.max(0.3, Math.abs(m.x) - Math.abs(from.x)), 0.3, 1) : 1, y0 = how === "foot" ? R : 2.05, p = goal ? fly(shotFrom({ x: from.x, y: y0, z: from.z }, { x: m.x, y: my, z: m.z }, air), air * part) : { x: m.x, y: my, z: m.z }, d = towards(from, p), n = { x: -d.z, z: d.x };
      const base = plus(p, d, 0.38), ready = { x: Math.sign(m.x) * (deepX + 0.35), z: clamp((from.z * 1.2) / Math.max(1.2, 52.5 - Math.abs(from.x)), -2.2, 2.2) }, own = (ready.x - base.x) * n.x + (ready.z - base.z) * n.z, sign = Math.sign(own) || 1, off = goal ? clamp(Math.abs(own), 1.05, 2.9) : Math.min((0.15 + 0.85 * ((coin * 43.7) % 1)) * Math.abs(own) /* some he reads better than others */, clamp(0.35 + 3 * (air - 0.12), 0.35, 2.35)), lots = [97.31, 57.17, 31.73].map((v) => (coin * v) % 1) as [number, number, number];
      const short = goal ? Math.min(off - 0.42, 2.3) : off, what = chooseSave(p.y, short, air, caught, lots), begin = what.kind === "dive" ? clamp(air - 0.1, 0.36, 0.8) : what.kind === "foot" ? clamp(air - 0.05, 0.28, 0.4) : clamp(air - 0.06, 0.28, 0.4), keep = (q: V2) => ({ x: Math.sign(m.x) * clamp(Math.abs(q.x), 49.4, 52.25), z: q.z }), to = plus(p, n, sign * (off - short));
      return { kind: what.kind, hands: what.hands, held: caught, begin, meets: on(shot + air * part + (goal ? 0.05 : 0)), wait: keep(plus(base, n, sign * off)), near: keep(plus(base, n, sign * (goal ? off : what.rest))), to: { x: to.x, y: p.y, z: to.z }, into: { x: d.x, y: 0, z: d.z }, stays: goal ? 1.3 : 0 };
    })();
    /* a check: play has stopped, the referee waits with a hand to his ear, then the decision */
    const said = lone ? ev : late && struck ? { ...ev, check: "goal", decision: "goal struck off", reason: "offside" } : vars.find((v) => v.player === ev.player && Math.abs(v.t - ev.t) < 0.6 && ((ev.type === "goal" && v.decision === "goal given") || (ev.type === "red" && v.decision === "red card given"))); let end = shot + (goal ? AFTER_GOAL : card ? AFTER_FOUL : flat ? AFTER_FLAG : AFTER);
    if (said) { const from = goal ? arrives + 3 : shot + 4, screen = onScreen(said.check!, said.reason), until = from + reviewTime(m, screen); checks.push({ about: said.check as Check["about"], decision: said.decision!, ...(said.reason ? { reason: said.reason } : {}), side, player: ev.player, from, until, scene: K, screen }); end = until + 2.4; }
    const offside = late ? { pass: acts[passed]!.free, act: passed, who: side * 11 + shooter, over: 0.35 + rand() * 1.25, flag: flat ? acts[passed]!.free + 1.05 + (passed >= 0 ? passTime(gapOf(acts[passed]!.to, final.from)) * 0.5 : 0) : 0, line: 0, x: 0 } : null;
    const stop = foul ? { side: (back2 ? def : side) as 0 | 1, spot: { x: m.x, z: m.z } } : flat ? { side: def, spot: { x: m.x, z: m.z } } : struck ? { side: def, spot: world(side, clamp(X, 60, 99), Y) } : null;
    scenes.push({ gk, kind, how, set, rival, ev, alive, start, shot, end, side, saved, goal, stands: goal && !struck, caught, arrives, mouth: { x: m.x, z: m.z, y: lost ? R : my }, spot: world(side, X, Y), cast, star: side * 11 + shooter, foul, offside, stop, check: said ? checks.length - 1 : -1 });
    if (foul?.red) off.set(foul.offender, said ? end - 1.2 : shot + 2.4);
  }
  /* changes after the last chance get the last stop in play */
  const last = scenes.at(-1)!; lastSave(last); queue.push(...subs.slice(due)); let n = 0; fresh.clear(); for (const q of queue) if (change(q, last.end, last.end + (last.saved && !last.goal ? 0 : 8.6 + n * 0.45), !last.saved || last.goal)) n++;
  return { scenes, acts, firsts, ends, moves, duels, off, names, swaps, lined, kicks, checks, seats, total: last.end + (n && (!last.saved || last.goal) ? 12 + n * 0.45 : 2.5) };
}

/** Plans the match, walks it, and gives players more time wherever one arrived late. A page that already knows how much passes it in. */
/** The way of everyone who waits to come on or has just gone off, thirty places a second. Those two never share the pitch. */
export type Guest = { swap: Swap; /** Comes on: from when he is there. Has gone off: from when on. */ coming: { from: number; at: (t: number) => Man3 }; going: { until: number; at: (t: number) => Man3 } };
function guests(W: ReturnType<typeof walk>): Guest[] {
  const path = (from: number, seconds: number, p: Man3, to: (t: number, p: Man3) => V2, top: number, pull: number) => {
    const n = Math.ceil(seconds * HZ) + 1, T = new Float32Array(n * 4), m = { ...p }, dt = 1 / HZ;
    for (let i = 0; i < n; i++) { T.set([m.x, m.z, m.vx, m.vz], i * 4); const g = to(from + i * dt, m), dx = g.x - m.x, dz = g.z - m.z, d = len(dx, dz) || 1, v = Math.min(top, d * 1.3); let ax = ((dx / d) * v - m.vx) * 3, az = ((dz / d) * v - m.vz) * 3; const a = len(ax, az); if (a > pull) { ax *= pull / a; az *= pull / a; } m.vx += ax * dt; m.vz += az * dt; m.x += m.vx * dt; m.z += m.vz * dt; }
    return (t: number): Man3 => { const f = clamp((t - from) * HZ, 0, n - 1.001), i = Math.floor(f) * 4, u = f - Math.floor(f), c = (k: number) => mixv(T[i + k]!, T[i + 4 + k]!, u); return { x: c(0), z: c(1), vx: c(2), vz: c(3) }; };
  };
  return W.swaps.filter((w) => w.seen).map((w, k) => {
    const dir = w.side ? 1 : -1, from = w.at - 9, out = W.look(w.at - 1.01 / HZ, w.i), near = out.z < 0, seat = { x: dir * (8.5 + (k % 5) * 0.95), z: -36.05 };
    return { swap: w, coming: { from, at: path(from, 9.1, { x: w.x + dir * 6.5, z: -35.9, vx: 0, vz: 0 }, () => ({ x: w.x, z: -34.95 }), 1.5, 2.2) }, going: { until: w.at + 60, at: path(w.at, 60, out, near ? (_, p) => (Math.abs(p.x - seat.x) > 1.2 ? { x: seat.x, z: -35.5 } : seat) : () => ({ x: dir * 51, z: 35.75 }), 1.7, 3.2) } };
  });
}

/** The best ways come from different tries, so two of them may play out the same tackle. Where the man has another one left, that is the one meant;
 *  where he has not, the less wise of the two scenes is drawn anew. Gives those scenes. */
function sharing(top: Map<number, { bad: number; way: Made }>, works: readonly Work[]): number[] {
  const all = [...top].sort((a, b) => a[1].bad - b[1].bad || a[0] - b[0]), held = new Set(all.flatMap(([, w]) => w.way.legs.map((l) => l.work))), seen = new Set<number>(), out: number[] = [];
  for (const [s, w] of all) {
    const legs = w.way.legs.map((l) => { if (!seen.has(l.work)) { seen.add(l.work); return l; } const was = works[l.work]!, other = works.findIndex((o, i) => !held.has(i) && o.side === was.side && o.player === was.player && o.kind === was.kind); if (other < 0) return null; held.add(other); seen.add(other); return { ...l, work: other }; });
    if (legs.includes(null)) out.push(s); else if (legs.some((l, i) => l !== w.way.legs[i])) top.set(s, { ...w, way: { ...w.way, legs: legs as Leg[] } });
  }
  return out;
}

function stageOnce(/** Which drawing of the same match this is: other passes, other runs, the same events. */ salt: number, events: Ev[], eleven: [Man[], Man[]], place: Map<string, string>, known?: { wait: Patience; beds: Bed[]; ways: number[][]; lift?: number[]; aside?: Aside; made?: Record<string, Made>; past?: Record<string, Past> }, /** The shapes both sides play in, minute by minute. With them the eleven must be seated for the first one. */ forms: [Shape[], Shape[]] | null = null, subs: Sub[] = [], /** Tackles won and passes cut out, for each man as often as the forecast counts them. */ works: readonly Work[] = [], /** How each man differs from others in his place, by name. */ traits: Traits = {}, /** Who takes men on, how often, and how often it comes off. */ takes: readonly Take[] = [], /** What each man is like at it. */ gifts: Record<string, Gift> = {}) {
  const wait: Patience = { ...known?.wait }, lift = new Set(known?.lift ?? []), shut = new Set<string>(), aside: Aside = { ...known?.aside }, story: Story = { made: new Map(Object.entries(known?.made ?? {}).map(([k, m]) => [Number(k), m])), memory: new Map(), tries: new Map(salt ? events.map((_, s) => [s, salt * 20] as const) : []), traits, past: { ...known?.past }, takes, gifts };
  let best = walk(events, eleven, place, wait, known?.beds ?? [], known?.ways ?? [], forms, subs, lift, shut, aside, works, story, known ? HZ : HZ / 2);
  /* The first ways are drawn on where everyone ought to stand. Walked once, it shows where they really stood when each ball was
     played: every pass a real player would not have chosen there, or that somebody stood in the way of, is drawn anew from those
     places, scene by scene, and the wisest way of all tries is kept. */
  if (!known) { const top = new Map<number, { bad: number; way: Made }>();
    for (let i = 0; ; i++) {
      const bad = doubts(best); for (const { k } of blocked(best, 5)) { const q = best.acts[k]!, s = best.scenes.findIndex((s) => q.free <= s.end); if (s >= 0) { bad[s]! += 1.5; if (q.by !== "still" && k + 1 < best.ends[s]!) shut.add(`${s}:${q.who}>${best.acts[k + 1]!.who}`); } }
      bad.forEach((v, s) => { const had = top.get(s); if (!had || v < had.bad - 1e-6) top.set(s, { bad: v, way: story.made.get(s)! }); }); const twice = i < 10 ? sharing(top, works) : [], again = i < 6 ? [...top].filter(([s, w]) => w.bad > 0.6 || twice.includes(s)).map(([s]) => s) : twice; for (const s of twice) top.delete(s);
      for (const [s, w] of top) story.made.set(s, w.way);
      for (const s of again) { story.made.delete(s); story.tries.set(s, salt * 20 + i + 1); story.memory.set(s, snapsOf(best, s)); }
      best = walk(events, eleven, place, wait, [], [], forms, subs, lift, shut, aside, works, story, again.length ? HZ / 2 : HZ); if (!again.length) break;
    } }
  if (!known && takes.length) best = takeOn(best, story, takes, gifts, wait, () => walk(events, eleven, place, wait, [], [], forms, subs, lift, shut, aside, works, story));
  // Where it still would not get through, he moves a few steps to open the way, or the one on the ball does.
  if (!known) for (let i = 0; i < 2; i++) { let moved = false; for (const b of blocked(best, 5)) { const { k } = b, s = best.moves.findLastIndex((m) => m.from <= k + 1); if (s < 0) continue; const m = best.moves[s]!, j = k + 1 - m.from; if (j >= m.n) continue; const his = j < m.n - 1, at = his ? j : j - 1; if (at < 0) continue;
      const d = clamp((1.7 - Math.abs(b.w)) / Math.max(0.25, his ? b.u : 1 - b.u), 0.8, 4) * (b.w >= 0 ? -1 : 1) * (best.scenes[s]!.side ? -1 : 1), had = aside[`${s}:${at}`] ?? [0, 0]; if (Math.hypot(...had) > 7) continue; aside[`${s}:${at}`] = [round2(had[0] - b.d.z * d), round2(had[1] + b.d.x * d)]; moved = true; }
    if (!moved) break; best = walk(events, eleven, place, wait, [], [], forms, subs, lift, shut, aside, works, story); }
  // Waiting only helps a man who is still running; where it does not bring him closer it is taken back.
  const tried = new Map<number, { far: number; had: number; vain: number }>(), settled = new Set<number>();
  if (!known) for (let i = 0; i < 12; i++) {
    let late = false; best.missed.forEach((far, k) => {
      const t = tried.get(k), had = wait[k] ?? 0; if (settled.has(k)) return;
      /* A shot at the first touch only counts where it is meant to be: the back line needs a while to drop before the man may go, so one try in vain is not the end. */
      if (t && far > t.far - 0.5 && far > 2.2 && ((best.exact.has(k) && best.acts[k]?.out === "shot") || best.acts[k]?.by === "still") && t.vain < 2) { tried.set(k, { far: Math.min(far, t.far), had: t.had, vain: t.vain + 1 }); wait[k] = Math.min(6.5, had + 1.6); late = true; return; }
      if (t && far > t.far - 0.5) { settled.add(k); if (t.had) wait[k] = t.had; else delete wait[k]; late = true; return; }
      if (far > (best.exact.has(k) ? 0.7 : 1.8) && had < 5) { tried.set(k, { far, had, vain: 0 }); wait[k] = had + Math.min(1.8, 0.25 + far / 5); late = true; }
    });
    if (!late && i) break; best = walk(events, eleven, place, wait, best.beds, [], forms, subs, lift, shut, aside, works, story);
  }
  const round = (v: number) => Math.round(v * 10) / 10; let ways = known?.ways ?? [];
  /** Now that it is settled who strikes the ball from where, everyone else learns the exact line and stays off it. */
  const learn = () => { ways = best.acts.map((a) => [a.b.x, a.b.z, a.a.x, a.a.z].map(round)); best = walk(events, eleven, place, wait, best.beds, ways, forms, subs, lift, shut, aside, works, story); };
  /** The ball needs as long as the way from the boot to the goal takes: some strike it a few metres from where the move was drawn. */
  const measure = () => best.scenes.forEach((s, k) => { const q = best.acts[best.ends[k]!]; if (q?.out !== "shot") return; const extra = gapOf(s.mouth, q.a) - gapOf(s.mouth, q.to); if (Math.abs(extra) > 1.2) aside[`${k}:shot`] = [round2(extra), 0]; else delete aside[`${k}:shot`]; });
  if (!known) { measure(); learn(); measure(); learn(); }
  // Only what would still run into someone goes over him: the man on the ball sees it before he plays it.
  if (!known) for (let i = 0; i < 3; i++) { const had = lift.size; for (const { k } of blocked(best)) lift.add(k); if (lift.size === had) break; learn(); }
  if (!known) learn();
  /* Last word to the laws: whatever a referee would still not accept gets more time, and the cleanest version is kept. */
  /** How often the ball is played while the man who plays it is not beside it: a match that keeps the laws but parts the ball from its players is no better. */
  const apart = (W: typeof best) => { const { ballOnly } = film(W); let n = 0; for (const q of W.acts) if (q.who >= 0) for (const t of [q.recv, q.free]) { if ((t === q.recv && q.by === "still") || (t === q.free && (q.by === "gloves" || q.out === "none"))) continue; const m = W.look(t, q.who), b = ballOnly(t); if (Math.hypot(m.x - b.x, m.z - b.z) > (q.by === "gloves" || q.by === "hands" ? 2.2 : q.how === "dive" ? 1.45 : 1.05)) n++; } return n; };
  let kept = wait, clean = inspect(best).length;
  if (!known) for (let i = 0, trial = { ...wait }, from = best; clean && i < 7; i++) {
    for (const b of inspect(from)) if (b.kind === "first time") { const up = trial[-b.act - 1] ?? 0; if (up >= 0.5) trial[b.act] = Math.min(9, (trial[b.act] ?? 0) + 0.8); trial[-b.act - 1] = Math.min(0.9, up + clamp(b.by / 8, 0.2, 0.5)); } for (const k of new Set(inspect(from).filter((b) => b.kind !== "first time").map((b) => b.act))) trial[k] = Math.min(9, (trial[k] ?? 0) + 1.4); const again = walk(events, eleven, place, trial, from.beds, ways, forms, subs, lift, shut, aside, works, story), bad = inspect(again).length, lines = again.acts.map((a) => [a.b.x, a.b.z, a.a.x, a.a.z].map(round)); from = again;
    if (bad < clean) { const own = walk(events, eleven, place, trial, again.beds, lines, forms, subs, lift, shut, aside, works, story); const left = inspect(own).length; if (left < clean && apart(own) <= apart(best)) { best = own; ways = lines; kept = { ...trial }; clean = left; } if (left) from = own; /* what is still wrong once the runs are fixed is what the next round works on */ }
  }
  /* Time alone does not help a man with fifty metres to go: he paces himself to be there on the dot, and with more time he only runs slower. One who still comes late gets seconds in hand. */
  if (!known) for (let i = 0; clean && i < 4; i++) {
    const trial = { ...kept }; for (const b of inspect(best)) if (b.kind !== "first time" && best.acts[b.act] && b.law !== "nearer than ten yards") trial[HURRY + b.act] = 0.8 + i * 0.6;
    const again = walk(events, eleven, place, trial, best.beds, ways, forms, subs, lift, shut, aside, works, story), lines = again.acts.map((a) => [a.b.x, a.b.z, a.a.x, a.a.z].map(round)), own = walk(events, eleven, place, trial, again.beds, lines, forms, subs, lift, shut, aside, works, story), left = inspect(own).length;
    if (left < clean && apart(own) <= apart(best)) { best = own; ways = lines; kept = trial; clean = left; }
  }
  const beds = known?.beds ?? best.used, seen = film(best); sidestep(best, seen.ballOnly); solid(best); judge(best); const duels: Duel[] = [...best.duels.map((d) => ({ ...d, t: best.acts[d.act]!.recv })), ...best.acts.flatMap((q, act): Duel[] => { const d = best.pasts.get(q); if (!d || !goesPast(best, act)) return []; const side = q.who < 11 ? 0 : 1; return [{ side, player: best.swaps.findLast((w) => w.i === q.who && d.at >= w.at)?.on ?? best.names[side]![q.who % 11]!, kind: "past", counted: true, act, i: q.who, foe: d.foe, t: d.at }]; })].sort((a, b) => a.t - b.t);
  return { ...best, ...seen, duels, stabs: stabsOf(best, seen.ballOnly), brushes: brushesOf(best, seen.ballOnly), /** Who has this place at this moment. */ nameAt: (i: number, t: number) => best.swaps.findLast((w) => w.i === i && t >= w.at - 1e-6)?.on ?? best.names[i < 11 ? 0 : 1]![i % 11]!, /** His place in the formation at this moment. */ roleAt: (i: number, t: number): string => { const l = best.seats[i < 11 ? 0 : 1]!; return (l.findLast((q) => q.t <= t) ?? l[0]!).slots[i % 11]!.role; }, guests: guests(best), /** Whether he has already been sent off at this time. */ sentOff: (i: number, t: number) => { const at = best.off.get(i); return at !== undefined && t > at + 1; }, crew: officials(best, seen.ballOnly), patience: { wait: kept, beds, ways, lift: [...lift], aside, made: Object.fromEntries(story.made), past: story.past }, ...cutsOf(best) };
}
/** More time does not cure everything. A match in which a referee would still find something is drawn again with other passes and other runs, up to three times, and the cleanest one is kept. */
export function stageMatch(...args: Parameters<typeof stageOnce> extends [number, ...infer A] ? A : never): ReturnType<typeof stageOnce> {
  let best = stageOnce(0, ...args), left = args[3] ? 0 : inspect(best).length;
  for (let salt = 1; left && salt <= 3; salt++) { const other = stageOnce(salt, ...args), n = inspect(other).length; if (n < left) { best = other; left = n; } }
  return best;
}
/** Whether a man really goes past the other one in this spell: in front of him first, left behind after, nobody else in the way. */
function goesPast(W: ReturnType<typeof walk>, k: number): boolean {
  const q = W.acts[k]!, d = W.pasts.get(q); if (!d || d.foe < 0 || (W.missed[k] ?? 0) > 1.6 || (W.missed[k + 1] ?? 0) > 3) return false; const way = sidesOf(q).way, ahead = (t: number) => { const a = W.look(t, q.who), b = W.look(t, d.foe); return (b.x - a.x) * way.x + (b.z - a.z) * way.z; }, gap = (t: number, i: number) => gapOf(W.look(t, q.who), W.look(t, i));
  const near = Math.min(...[-0.6, -0.45, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.35, 0.5].map((u) => gap(d.at + u, d.foe))), end = Math.min(q.free, d.at + 0.7); if (near < 0.7 || near > 2.5 || ahead(Math.max(q.recv, d.at - 1)) < 0.9 || ahead(end) > -0.5) return false;
  for (let i = 0; i < 22; i++) if (i !== d.foe && i !== q.who && !((W.off.get(i) ?? 1e9) < d.at)) for (const u of [-0.8, -0.4, 0, 0.4, 0.8]) if (d.at + u <= q.free && gap(d.at + u, i) < 1.15) return false;
  return true;
}
/** The runs with the ball in which somebody is taken on. The men the forecast has going past others today come first, never more often than it says; each has to work out on the grass, or another run is tried. */
function takeOn(W: ReturnType<typeof walk>, story: Story, takes: readonly Take[], gifts: Record<string, Gift>, wait: Patience, again: () => ReturnType<typeof walk>): ReturnType<typeof walk> {
  const nameOf = (i: number, t: number) => W.swaps.findLast((w) => w.i === i && t >= w.at)?.on ?? W.names[i < 11 ? 0 : 1]![i % 11]!, banned = new Set<number>(), given = new Set<number>(), failed = new Map<number, number>(), had = new Set<string>(); let best = W;
  for (let round = 0; round < 7; round++) {
    if (round) for (const k of Object.keys(story.past).map(Number)) if (!goesPast(best, k)) { const late = Math.max(best.missed[k] ?? 0, (best.missed[k + 1] ?? 0) - 1.4), j = (best.missed[k] ?? 0) > 1.6 ? k : k + 1; if (round < 5 && late > 1.6 && !given.has(k)) { given.add(k); wait[j] = (wait[j] ?? 0) + Math.min(1.8, 0.25 + late / 5); continue; } failed.set(k, (failed.get(k) ?? 0) + 1); if (failed.get(k)! > 2) banned.add(k); delete story.past[k]; }
    const left = new Map(takes.map((q) => [`${q.side}:${q.player}`, q.won])), keyOf = (k: number) => { const q = best.acts[k]!; return `${q.who < 11 ? 0 : 1}:${nameOf(q.who, q.recv)}`; }; for (const k of Object.keys(story.past).map(Number)) left.set(keyOf(k), (left.get(keyOf(k)) ?? 0) - 1);
    const found: { k: number; u: number; B: Past }[] = []; if (round < 6) best.acts.forEach((q, k) => {
      if (!q.able || q.past || banned.has(k) || q.who < 0 || q.who % 11 === 0 || (left.get(keyOf(k)) ?? 0) <= 0 || !best.acts[k - 1] || [-1, 1].some((d) => story.past[k + d])) return; const team = q.who < 11 ? 0 : 1, rand = mulberry(77003 + k * 9176 + round), u = [rand(), rand(), rand()] as const, side = nameOf(q.who, q.recv), gift = gifts[side] ?? {};
      const t = (q.recv + q.free) / 2, me = best.look(t, q.who); let near = 1e9, foe = -1, room = [0, 0]; const way = towards(q.from, q.to), run = gapOf(q.from, q.to) > 1 ? way : { x: team ? -1 : 1, z: 0 };
      for (let i = team ? 0 : 11, e = i + 11; i < e; i++) { if (i % 11 === 0 || (best.off.get(i) ?? 1e9) < t) continue; const o = best.look(t, i), d = gapOf(o, me), ahead = (o.x - me.x) * run.x + (o.z - me.z) * run.z; if (d < 14) room[(o.x - me.x) * run.z - (o.z - me.z) * run.x >= 0 ? 0 : 1]! += 1 / (1 + d); if (d + Math.max(0, -ahead) * 0.7 < near) { near = d + Math.max(0, -ahead) * 0.7; foe = i; } }
      if (foe < 0 || near > 11) return; const list = best.seats[team]!, role = PLACE[(list.findLast((x) => x.t <= t) ?? list[0]!).slots[q.who % 11]!.role as keyof typeof PLACE] ?? "CM", up = along(team, q.to.x); if (up < 34) return;
      const wide = Math.abs(q.to.z), mean = (l: V2): [number, number] => [along(team, l.x), team ? 34 - l.z : l.z + 34], out: 1 | -1 = Math.abs(room[0]! - room[1]!) < 0.05 ? (u[2] < 0.5 ? 1 : -1) : room[0]! < room[1]! ? 1 : -1; const B0 = pickPast(role, gift, 105 - up, wide, u, out), base = Math.min(3, left.get(keyOf(k))!) * 0.5 + (gift.take ?? 0) * 0.4 + (up - 60) / 60 + (q.free - q.recv > 1.1 ? 0.5 : 0) + (role === "W" ? 0.5 : role === "CF" || role === "AM" || role === "FB" ? 0.25 : 0) - 0.3 * (failed.get(k) ?? 0);
      /* the run as it would be, to either side, long or short: he has to be there when the ball comes, somebody must be able to stand in front of him in time, and nobody else may be in the way */
      let top: { k: number; u: number; B: Past } | null = null; for (let v = 0; v < 4; v++) {
        const B: Past = { ...B0, out: v & 1 ? (B0.out === 1 ? -1 : 1) : B0.out, far: v & 2 ? Math.max(7.2, B0.far * 0.8) : B0.far }, g = ghost(B, mean(q.from), mean(q.to), 0), as = { from: world(team, ...g.from), to: q.to, recv: q.recv, free: q.recv + g.s, past: B }; if (gapOf(as.from, as.to) < 5.6 || had.has(`${k}:${B.out}:${v & 2}`)) continue;
        const back = gapOf(as.from, q.from) - 1.5 - 3.4 * (q.recv - best.acts[k - 1]!.free); if (back > 3) continue; const at = levelAt(as), spot = foeAt(as, at - 0.9), m = manAt(as, at); let first = 1e9, who = -1, second = 1e9;
        for (let i = team ? 0 : 11, e = i + 11; i < e; i++) if (i % 11 && (best.off.get(i) ?? 1e9) >= t) { const d = gapOf(best.look(at - 2.5, i), spot); if (d < first) { first = d; who = i; } } if (first > 8) continue;
        for (let i = team ? 0 : 11, e = i + 11; i < e; i++) if (i % 11 && i !== who && (best.off.get(i) ?? 1e9) >= t) second = Math.min(second, gapOf(best.look(at, i), m));
        const u = base - Math.max(0, first - 3) * 0.22 - Math.max(0, 3 - second) * 0.4 - Math.max(0, back) * 0.3 - (v & 1 ? 0.15 : 0) - (v & 2 ? 0.1 : 0); if (!top || u > top.u) top = { k, u, B };
      } if (top) found.push(top);
    });
    found.sort((a, b) => b.u - a.u); let made = Object.keys(story.past).length, fresh = 0; for (const f of found) { if (made >= 24) break; const key = keyOf(f.k); if ((left.get(key) ?? 0) <= 0 || story.past[f.k - 1] || story.past[f.k + 1]) continue; story.past[f.k] = f.B; had.add(`${f.k}:${f.B.out}:${f.B.far < 8.7 ? 2 : 0}`); left.set(key, left.get(key)! - 1); made++; fresh++; }
    best = again(); if (!fresh && Object.keys(story.past).every((k) => goesPast(best, Number(k)))) break;
  }
  return best;
}
/** Where everybody was at one moment, in the measure of one side: own men first. */
const placesAt = (W: ReturnType<typeof walk>, team: number, t: number): Float32Array => { const l = new Float32Array(88), f = team ? -1 : 1; for (let i = 0; i < 22; i++) { const m = W.look(t, ((i < 11 ? team : 1 - team) * 11) + (i % 11)); l.set([along(team, m.x), 34 + m.z * f, m.vx * f, m.vz * f], i * 4); } return l; };
/** What a scene looked like the last time through: at every spell on the ball, when it came and when it went. */
function snapsOf(W: ReturnType<typeof walk>, s: number): Snap[] {
  const l: Snap[] = []; for (let k = Math.max(0, W.firsts[s]! - 1); k <= W.ends[s]!; k++) { const q = W.acts[k]!; if (q.who < 0) continue; const team = q.who < 11 ? 0 : 1; for (const [t, b] of q.free - q.recv > 0.5 ? ([[q.recv, q.from], [q.free, q.to]] as const) : ([[q.free, q.to]] as const)) l.push({ team, x: along(team, b.x), y: team ? 34 - b.z : b.z + 34, at: placesAt(W, team, t) }); } return l;
}
/** How far the passes of each scene fall short of what a real player would have done, seen from where everybody stood when they were played. Zero is as wise as people are. */
function doubts(W: ReturnType<typeof walk>): number[] {
  const bad = W.scenes.map(() => 0); W.scenes.forEach((s, j) => { for (let k = W.firsts[j]!; k < W.ends[j]!; k++) { const q = W.acts[k]!, n = W.acts[k + 1]!; if (q.who < 0 || n.who < 0 || q.who === n.who || (q.who < 11) !== (n.who < 11) || q.by === "still" || q.by === "hands" || q.by === "gloves" || q.tackle || (q.out !== "pass" && q.out !== "high")) continue;
    const team = q.who < 11 ? 0 : 1, l = placesAt(W, team, q.free), man = (i: number): Spot => ({ x: l[i * 4]!, y: l[i * 4 + 1]!, vx: l[i * 4 + 2]!, vy: l[i * 4 + 3]!, keeper: i % 11 === 0 }), gone = (i: number) => { const at = W.off.get((i < 11 ? team : 1 - team) * 11 + (i % 11)); return at !== undefined && q.free > at; }, foes = Array.from({ length: 11 }, (_, i) => 11 + i).filter((i) => !gone(i)).map(man), me = { x: along(team, q.to.x), y: team ? 34 - q.to.z : q.to.z + 34 }, own = q.who % 11, to = n.who % 11;
    let top = -1e9, his = 0; for (let i = 0; i < 11; i++) { if (i === own || gone(i)) continue; const u = looks(me, man(i), foes) + (W.hub(team, i, q.free)); if (i === to) his = u; if (u > top) top = u; } bad[j]! += Math.max(0, top - his - 1.1) * (k === W.ends[j]! - 1 && !s.set ? 0.5 : 1); } }); return bad;
}
/** Passes along the grass with an opponent less than a stride from their line at the moment they are played. */
function blocked(W: ReturnType<typeof walk>, least = 13) {
  return W.acts.flatMap((q, k): { k: number; /** How far along, 0 to 1. */ u: number; /** How far off its line, to the right positive. */ w: number; d: V2 }[] => { const n = W.acts[k + 1]; if (q.out !== "pass" || !n || q.who < 0 || n.who < 0 || (q.who < 11) !== (n.who < 11)) return []; const l = gapOf(q.b, n.a); if (l < least) return []; const d = towards(q.b, n.a);
    for (let i = q.who < 11 ? 11 : 0, e = i + 11; i < e; i++) { const p = W.look(q.free, i), u = (p.x - q.b.x) * d.x + (p.z - q.b.z) * d.z, w = (p.x - q.b.x) * -d.z + (p.z - q.b.z) * d.x; /* a man close to the kick has no time to put a leg out, one further off has */ if (u > l * 0.1 && u < l * 0.93 && Math.abs(w) < clamp(0.55 + (u / 11 - 0.25) * 1.4, 0.55, 1)) return [{ k, u: u / l, w, d }]; } return []; });
}
/**
 * What a broadcast leaves out: the time in which the ball is dead and nothing is decided. Everybody still walks to his
 * place at a man's pace; playing the match simply goes from the moment the ball is dead to just before it is struck again.
 * Changes and checks stay in the picture.
 */
function cutsOf(W: ReturnType<typeof walk>) {
  const cuts: { from: number; to: number }[] = [], keep = [...W.swaps.filter((w) => w.seen).map((w) => [w.at - 2.4, w.at + 1.8]), ...W.checks.map((c) => [c.from - 0.6, c.until + 2.6])].sort((a, b) => a[0]! - b[0]!);
  W.acts.forEach((q, k) => { if (q.by !== "still") return; const s = W.scenes.findLast((s) => s.end < q.free && s.end > (W.acts[k - 1]?.free ?? 0) - 12), set = W.scenes.find((s) => s.set && Math.abs(s.set.kick - q.free) < 0.01), b4 = W.acts[k - 1], out = b4?.who === -1 ? W.acts[k - 2] : b4;
    let a = set ? (out?.free ?? 0) + 2.2 : Math.max(s?.end ?? 0, (out?.free ?? 0) + 0.6); const to = q.free - (set ? 2.9 : q.who % 11 === 0 ? 2.3 : 1.9);
    for (const [f, u] of [...keep, [to, to]]) { if (u! <= a) continue; const e = Math.min(f!, to); if (e - a > 1.4) cuts.push({ from: a, to: e }); a = Math.max(a, u!); if (a >= to) break; } });
  { // after the last thing that happens there is only the whistle left
    const l = W.acts.at(-1)!; let a = Math.max(W.scenes.at(-1)?.end ?? 0, l.free + 2.2); const to = W.total - 2.6; for (const [f, u] of [...keep, [to, to]]) { if (u! <= a) continue; const e = Math.min(f!, to); if (e - a > 1.4) cuts.push({ from: a, to: e }); a = Math.max(a, u!); if (a >= to) break; }
  }
  return { cuts, /** One step on while playing, past whatever is left out. */ next: (now: number, step: number): number => { const t = now + step, c = cuts.find((c) => t > c.from && t < c.to); return c ? c.to : t; } };
}
type Bed = { who: number; x: number; z: number } | null;
type Going = { x: number; z: number; vx: number; vz: number };
/** What the tackle gives the other man, and where that leaves him lying. */
const shove = (f: { hit: Going; by: Going }): V2 => { const v = len(f.by.vx, f.by.vz) || 1; return { x: (f.by.vx / v) * 1.1 + f.hit.vx * 0.12, z: (f.by.vz / v) * 1.1 + f.hit.vz * 0.12 }; };
const bedOf = (hit: Going, push: V2) => restsAt(hit.x, hit.z, hit.vx + push.x, hit.vz + push.z);

/* ---------- the walk: twenty-two pairs of legs, once through the match ---------- */
function walk(events: Ev[], eleven: [Man[], Man[]], place: Map<string, string>, wait: Patience, /** Where someone lay last time through, so others walk round him. */ beds: Bed[], /** Where each spell on the ball really ended and began last time through. */ ways: number[][], forms: [Shape[], Shape[]] | null, subs: Sub[], lift: ReadonlySet<number>, /** Balls inside a move that would have run into someone, as scene:from>to. He looks for another man. */ shut: ReadonlySet<string>, /** Steps a man takes aside so that the ball can reach him, or leave him: scene:place in the move, metres forward and across. */ aside: Aside, works: readonly Work[], story: Story, /** Steps a second. Half as many are enough to see where everybody would stand. */ rate = HZ) {
  return stroll(plan(events, eleven, place, wait, forms, subs, lift, shut, aside, works, story), events, beds, ways, story, rate, wait);
}
function stroll(P: ReturnType<typeof plan>, events: Ev[], beds: Bed[], ways: number[][], story: Story, HZ: number, wait0: Patience) {
  const inHand = (k: number) => wait0[HURRY + k] ?? 0;
  const { scenes, acts, lined, total, checks } = P;
  /** Which spell on the ball a moment belongs to: the last one that has begun. */
  const spell = (t: number) => { let a = 0, b = acts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (acts[m]!.recv <= t) a = m; else b = m - 1; } return a; };
  const shotOf = new Map(scenes.map((s) => [s.shot, s])), index = new Map(acts.map((q, k) => [q, k])), runners = new Map(scenes.flatMap((s) => (s.offside ? [[s.offside.act + 1, s.offside] as const] : [])));
  /** Roughly where the ball is, enough for a team to keep its shape. */
  const rough = (t: number): V2 => {
    const k = spell(t), q = acts[k]!, n = acts[k + 1]; if (t <= q.free) { const u = q.by === "still" ? 1 : clamp((t - q.recv) / (q.free - q.recv || 1), 0, 1); return { x: mixv(q.from.x, q.to.x, u), z: mixv(q.from.z, q.to.z, u) }; }
    const s = q.out === "shot" ? shotOf.get(q.free) : undefined, to = s ? s.mouth : q.land ?? n?.from ?? q.to, until = s ? s.arrives : q.out === "loose" ? q.free + 2.4 : n?.recv ?? q.free + 1, u = clamp((t - q.free) / (until - q.free || 1), 0, 1); return { x: mixv(q.to.x, to.x, u), z: mixv(q.to.z, to.z, u) };
  };
  /** Who has which place at a moment, for one side. */
  const turnSeat = [0, 0], seated = (side: number, t: number) => { const l = P.seats[side]!; let k = turnSeat[side]!; while (l[k + 1] && l[k + 1]!.t <= t) k++; while (k && l[k]!.t > t) k--; turnSeat[side] = k; return l[k]!; };
  /** Team shape for a ball position, from real tracking, before anyone is asked to do something particular. Nobody stands perfectly still in it. */
  /** What tells the places apart, measured in six real matches (scripts/checks/roles.ts): with the ball the wingers and the striker stand on the last line and the full backs join in; the middle uses the whole width. Metres forward with the ball, and how much wider than drawn with it and without it. */
  const habit = (r: string): readonly [number, number, number] => HABIT[PLACE[r] ?? ""] ?? [0, 1, 1], keeperOut = (own: number, b: number) => mixv(b < 40 ? 0.5 + 0.1475 * b : 6.4 + 0.294 * (b - 40), b < 40 ? 0.6 + 0.3275 * b : 13.7 + 0.24 * (b - 40), own);
  const shape = (side: 0 | 1, i: number, sl: Slot, ball: V2, own: number, t: number): V2 => {
    const bx = along(side, ball.x), by = side ? 34 - ball.z : ball.z + 34, seed = i * 7.3 + side * 31; if (i === 0) { const g = stand(sl, own, bx, by), he = P.names[side]![0]!, sweeps = clamp(story.gifts[he]?.sweep ?? 0, -1.5, 1.5); return world(side, clamp(keeperOut(own, bx) + sweeps * 1.6 * ease((bx - 25) / 40), 1.5, 27), 34 + (g.y - 34) * 0.7); }
    const g = stand(sl, own, bx, by), f = sl.line === "D" ? 0.5 : 1, [up, w1, w0] = habit(sl.role); g.x += up * own * ease((bx - 22) / 25); g.y = 34 + (g.y - 34) * mixv(w0, w1, own); return world(side, clamp(g.x + Math.sin(t * 0.17 + seed * 2.1) * 0.9 * f, 3, 101), clamp(34 + (g.y - 34) * WIDE + Math.cos(t * 0.15 + seed * 1.7) * 0.9 * f, 2, 66));
  };
  /** Places at a kick-off: own half, and the other side ten yards from the ball. */
  const lineUp = (side: 0 | 1, i: number, sl: Slot, kicks: boolean): V2 => {
    const lead = sl.role === "CF" && !sl.right; let x = sl.line === "K" ? 5 : sl.line === "D" ? (sl.role === "LB" || sl.role === "LWB" ? 33 : 29) : sl.line === "M" ? 40 + (sl.front - 5) * 1.4 : 48.5, y = sl.line === "K" ? 34 : 34 + (sl.y - 34) * 1.25; if (lead) { x = kicks ? 51 : 43; y = 34; } else if (kicks && sl.line === "F" && Math.abs(y - 34) < 9) y = 34 + (y >= 34 ? 1 : -1) * 9;
    if (!kicks) { const d = len(x - 52.5, y - 34); if (d < 10) { x = 52.5 - (52.5 - x) * (10.2 / Math.max(0.1, d)); y = 34 + (y - 34) * (10.2 / Math.max(0.1, d)); } } void i; return world(side, Math.min(x, 51.2), clamp(y, 4, 64)); };

  /* what the rules ask for around a ball that lies still: from when, until when, and what the other side keeps clear of */
  const deadBalls = acts.flatMap((q, k) => (q.by === "still" ? [{ from: Math.max(q.recv - 5.5, (acts[k - 1]?.free ?? 0) - 1), until: q.free, side: (q.who < 11 ? 0 : 1) as 0 | 1, at: plus(q.to, towards(q.from, q.to), BOOT), goal: q.who % 11 === 0 }] : []));
  const lot = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  /** A run without the ball: from when until when, where to, how fast. */
  type Dash = { from: number; until: number; x: number; z: number; top: number }; const dashes: (Dash | null)[] = Array(22).fill(null), rested = new Float32Array(22), steps3 = Array.from({ length: 22 }, () => ({ x: 0, z: 0, go: [0, 0] as readonly [number, number] }));
  /** What each man is like, whoever has the place at the moment. */
  const he: Trait[] = Array.from({ length: 22 }, (_, i) => story.traits[P.names[i < 11 ? 0 : 1]![i % 11]!] ?? CALM), arriving = [...P.swaps].sort((a, b) => a.at - b.at); let arrived = 0;

  /** How fast he moves as the ball comes: about 2.2 m/s in a real match. The touch slows him, and he plants before he plays it. */
  const entry = (q: Act): number => { const g = gapOf(q.from, q.to), mean = g / Math.max(0.1, q.free - q.recv); return g < 0.4 ? 0 : clamp(1.9 + 1.6 * lot((index.get(q) ?? 0) + 3, q.who + 1), mean * 0.85, Math.min(5.6, mean * 2.5)); };
  /** Shots and tackles have a place given by the model or by the story; other touches only need to look right. */
  const exact = new Set(P.ends), firm = new Set([...exact].map((k) => acts[k]!));
  let dropped = -1; const EASE3 = 1 - Math.exp(-1 / HZ / 0.75), SOFT = 1 - Math.exp(-1 / HZ / LEGS.build), gone3 = new Uint8Array(22);
  const steps = Math.ceil(total * HZ) + 3, X = new Float32Array(steps * 22), Z = new Float32Array(steps * 22), dt = 1 / HZ, mine = Array.from({ length: 22 }, (_, i) => acts.filter((q) => q.who === i && q.by !== "gloves")), turnOf = new Int32Array(22);
  const p = Array.from({ length: 22 }, (_, i) => ({ ...lineUp((i < 11 ? 0 : 1) as 0 | 1, i % 11, P.seats[i < 11 ? 0 : 1]![0]!.slots[i % 11]!, (i < 11 ? 0 : 1) === (P.kicks[0]?.side ?? 0)), vx: 0, vz: 0, ax: 0, az: 0 }));
  /** Where one body leaves the list and another takes its number: no curve is drawn across it. */
  const tackles = acts.flatMap((q, k) => (q.tackle ? [{ t: q.recv, w: q.who, h: acts[k - 1]!.who }] : []));
  /** Who is taken on in each such spell: whoever can best be in front of him in time. */
  const taken = acts.filter((q) => q.past).map((q) => ({ q, at: levelAt(q), foe: -1, asked: false })), pasts = new Map(taken.map((d) => [d.q, d]));
  const cuts = new Map<number, number[]>(), LINE_Z = -34.95; let t0 = -1; const leaving = P.swaps.filter((w) => w.seen);
  /** Saves under way or done, by scene. */ const saves = new Map<number, Stopping>(); let stopping: Stopping | null = null;
  const goes3 = { x: 0, z: 0 }, seen3 = { x: 0, z: 0 }, calm = { x: 0, z: 0 }, /** The side with the ball moves up behind it, in no hurry. */ slow = { x: 0, z: 0 }, ownE = [1, 0], deepest = [0, 0], hold = [30, 30], rank = new Int32Array(22), far = new Float32Array(22), nigh = new Float32Array(22);
  /** How much is going on: little while a side keeps the ball in its own half, a lot near goal and in the seconds after the ball changed sides. Real attacks are run at half as much again as the rest of a match. */
  const filled = new Set<SetPiece>(); let haste = 0.3, had = 0, since = 99, judged = -1; /** Every run without the ball: who, when, and what kind. */ const sets: { who: number; t: number; kind: number }[] = [];
  for (let n = 0; n < steps; n++) {
    for (const w of leaving) if (t0 < w.at - 1e-6 && n * dt >= w.at - 1e-6) { Object.assign(p[w.i]!, { x: w.x, z: LINE_Z, vx: 0, vz: 0, ax: 0, az: 0 }); cuts.set(w.i, [...(cuts.get(w.i) ?? []), n]); } t0 = n * dt;
    const t = n * dt, k = Math.max(0, scenes.findLastIndex((s) => t >= s.start)), s = scenes[k]!, next = scenes[k + 1], gap = t < s.alive || (!!next && t > s.end && t < next.alive), c = spell(t), q0 = acts[c]!, after = acts[c + 1], ball = rough(t);
    const has = q0.who < 0 ? (after && after.who >= 0 ? (after.who < 11 ? 0 : 1) : s.side) : q0.own ? s.side : t > q0.free + 0.3 && after && after.who >= 0 && !after.own && q0.out !== "shot" ? (after.who < 11 ? 0 : 1) : q0.who < 11 ? 0 : 1, line = lined.find((l) => t > l.from && t < l.until), F = s.foul, whistle = F && t > s.shot && t < s.end, set = scenes.find((x) => x.set && t > x.set.from && t < x.set.until)?.set, falls = (s.how === "flip" || s.how === "dive") && t > s.shot && t < s.shot + LYING;
    /* The wall fills up as it does in a match: who stands furthest left takes the left end. Nobody walks through a team-mate to get to his place. */
    if (set && set.wall.size > 1 && set.toward && !filled.has(set)) { filled.add(set); const lx = -set.toward.z, lz = set.toward.x, men = [...set.wall].sort((a, b) => p[a]!.x * lx + p[a]!.z * lz - p[b]!.x * lx - p[b]!.z * lz), at = [...set.wall].map((i) => ({ s: set!.spots[i]!, r: set!.runs[i]! })).sort((a, b) => a.s.x * lx + a.s.z * lz - b.s.x * lx - b.s.z * lz); men.forEach((i, j) => { set!.spots[i] = at[j]!.s; set!.runs[i] = at[j]!.r; }); }
    /* the way the ball is about to take, or is taking: whoever is not involved keeps out of it */
    const lane = q0.out === "pass" || q0.out === "shot" || q0.out === "high" ? { a: ways[c] ? { x: ways[c]![0]!, z: ways[c]![1]! } : q0.to, b: q0.out === "shot" ? s.mouth : ways[c + 1] ? { x: ways[c + 1]![2]!, z: ways[c + 1]![3]! } : after?.from ?? q0.to, from: q0.free - 1.7, until: q0.out === "shot" ? s.arrives : after?.recv ?? 0, high: q0.out === "high" } : null, L = lane && t > lane.from && t < lane.until ? lane : null, ld = L ? towards(L.a, L.b) : null, ll = L ? gapOf(L.a, L.b) : 0;
    for (const [i, at] of P.off) gone3[i] = t > at ? 1 : 0;
    if (stopping && t > stopping.until) stopping = null; const lying = whistle && t < s.shot + LYING ? F!.victim : stopping && stopping.kind === "dive" && t > stopping.meets - 0.15 ? stopping.who : -1, T = tackles.find((d) => t > d.t - 2.2 && t < d.t + 0.7), wall3 = L ? set?.wall : undefined;
    /* what both teams know this instant: who has the ball, where the last line stands, who is nearest to the ball */
    const D0 = (1 - has) as 0 | 1, sent = (i: number) => gone3[i] === 1, SL = [seated(0, t).slots, seated(1, t).slots], ballA = along(has, ball.x), dead = deadBalls.find((d) => t > d.from && t <= d.until), trap = s.offside && t > s.offside.pass - 2.6 && t < s.offside.pass + 0.3 ? s.offside : null;
    { if (has !== had) { had = has; since = 0; } since += dt; const aim = dead || line || whistle || set || gap ? 0.12 : Math.min(1, 0.3 + 0.7 * Math.max(ease((ballA - 46) / 30), 1 - ease((since - 2.4) / 3))); haste += (aim - haste) * (1 - Math.exp(-dt / 0.55)); }
    { /* Real sides read where the play is going: the one with the ball moves before it is played, the other a moment later. Never beyond the end of the spell. */ let stop = q0.free, e = c; if (n % 6 === 0) { while (acts[e + 1] && acts[e + 1]!.who >= 0 && (acts[e + 1]!.who < 11 ? 0 : 1) === has && acts[e + 1]!.by !== "still" && acts[e]!.out !== "shot") e++; stop = acts[e]!.free; const quiet0 = dead || line || whistle || set || gap, a = rough(Math.max(t, Math.min(stop, t + (quiet0 ? 0 : LEAD.has)))), b = rough(Math.max(t, Math.min(stop, t + (quiet0 ? 0 : LEAD.not)))); Object.assign(goes3, { x: a.x, z: a.z }); Object.assign(seen3, { x: b.x, z: b.z }); }
      const w = n ? 1 - Math.exp(-dt / mixv(1.6, 1, haste)) : 1; calm.x += (seen3.x - calm.x) * w; calm.z += (seen3.z - calm.z) * w; const o = n ? 1 - Math.exp(-dt / mixv(2.8, 1.8, haste)) : 1; slow.x += (goes3.x - slow.x) * o; slow.z += (goes3.z - slow.z) * o; } // a team moves with the play, not with every touch
    for (const z of [0, 1]) ownE[z]! += ((z === has ? 1 : 0) - ownE[z]!) * (1 - Math.exp(-dt / (z === has ? 2.4 : 1.7))); // out of the defensive shape slowly, back into it faster
    { let base = 0, m = 0, a = 0, b = 0; for (let j = D0 * 11; j < D0 * 11 + 11; j++) { if (sent(j)) continue; const v = along(has, p[j]!.x); if (v > a) { b = a; a = v; } else if (v > b) b = v; if (j % 11 && SL[D0]![j % 11]!.line === "D") { base += along(has, shape(D0, j % 11, SL[D0]![j % 11]!, calm, 0, t).x); m++; } } deepest[has] = b;
      let want = m ? base / m : 30; const runner = after && after.who >= 0 && (after.who < 11 ? 0 : 1) === has && q0.who >= 0 && (q0.who < 11 ? 0 : 1) === has ? after : null; // whoever is about to get the ball draws the line back with him
      if (runner && !trap) { const need = along(has, runner.from.x) + 1.1, w = ease((t - q0.free + 3) / 1.5); if (need > Math.max(52.5, ballA - 1)) want = t > q0.free ? Math.max(want, need) : Math.max(want, mixv(want, need, w * 0.45)); }
      if (trap) { const m = p[trap.who]!, at = along(has, m.x) + (has ? -m.vx : m.vx) * Math.max(0, trap.pass - t); want = clamp(at - trap.over - 0.4, want - 8, want - 1.2); } want = clamp(want, 14, 100.5); hold[D0]! += (want - hold[D0]!) * (1 - Math.exp(-dt * (trap ? 5 : 3.4))); }
    while (arriving[arrived] && arriving[arrived]!.at <= t) { const w = arriving[arrived++]!; he[w.i] = story.traits[w.on] ?? CALM; dashes[w.i] = null; }
    /* who is nearest to the ball; of two who defend, the one who tackles more often goes to it a little sooner */
    for (let j = 0; j < 22; j++) { far[j] = len(p[j]!.x - ball.x, p[j]!.z - ball.z); nigh[j] = far[j]! - ((j < 11 ? 0 : 1) !== has ? 5 * he[j]!.bite : 0); } for (let j = 0; j < 22; j++) { let r = 0; for (let o = j < 11 ? 1 : 12; o < (j < 11 ? 11 : 22); o++) if (nigh[o]! < nigh[j]! && !sent(o)) r++; rank[j] = r; }
    const D = taken.find((d) => t > d.at - 2.8 && t < d.at + 0.55); if (D && !D.asked && t > D.at - 2.7) {
      D.asked = true; const side = D.q.who < 11 ? 1 : 0, when = Math.max(t + 0.35, D.at - 0.9), at = foeAt(D.q, when); let best = 1e9; for (let j = side * 11 + 1; j < side * 11 + 11; j++) { if (sent(j) || mine[j]!.some((a) => a.recv > t - 0.3 && a.recv < D.at + 1.4)) continue; const o = p[j]!, need = Math.max(0, len(at.x - o.x - o.vx * 0.4, at.z - o.z - o.vz * 0.4) - 0.3) / (when - t - 0.4); if (need < best) { best = need; D.foe = j; } } if (best > 5.4) D.foe = -1; }
    const limit = Math.max(52.5, ballA, deepest[has]!), quiet = gap || !!whistle || !!line || !!dead || !!set;
    /* Without the ball. Whenever it gets to a man, each of the others looks up once: he sets off, or he stays. The chances are learned from real runs. */
    const spot = (i: number): Spot => { const o = p[i]!; return { x: along(has, o.x), y: has ? 34 - o.z : o.z + 34, vx: has ? -o.vx : o.vx, vy: has ? -o.vz : o.vz }; }, whose = t > q0.free && after && after.who >= 0 && (after.who < 11 ? 0 : 1) === has ? after : q0;
    const others = quiet || (c === judged && n % 4) ? null : Array.from({ length: 11 }, (_, k) => D0 * 11 + k).filter((j) => !sent(j)).map(spot), carrier: Spot = t > q0.free && after ? { x: along(has, after.from.x), y: has ? 34 - after.from.z : after.from.z + 34 } : { x: ballA, y: has ? 34 - ball.z : ball.z + 34 };
    if (others && c !== judged) { judged = c;
      if (q0.who >= 0 && (q0.who < 11 ? 0 : 1) === has && q0.by !== "gloves" && q0.by !== "hands") {
        const me = { x: along(has, q0.from.x), y: has ? 34 - q0.from.z : q0.from.z + 34 }, all: Spot[] = [], S: Seen = { ball: me, foes: others, line: lastLine(others), time: Math.min(...others.map((f) => len(f.x - me.x, f.y - me.y))), keeps: q0.free - q0.recv, since }; for (let j = has * 11 + 1; j < has * 11 + 11; j++) if (!sent(j)) all.push(spot(j));
        for (let j = has * 11 + 1; j < has * 11 + 11; j++) { if (j === q0.who || sent(j) || dashes[j] || t < rested[j]! || leaving.some((w) => w.i === j && t > w.from - 3 && t < w.at)) continue; const soon = mine[j]!.find((q) => q.free > t); if (soon && soon.recv - t < 4.2) continue;
          const at = spot(j), g = GROUP_OF[SL[has]![j % 11]!.role]; if (!g) continue; let u = lot(j + 3, c); const kind = chances(at, S, g, he[j]!).findIndex((v) => (u -= v) < 0); if (kind < 0) continue;
          const r = runFrom(at, S, g, kind, all.filter((o) => len(o.x - at.x, o.y - at.y) > 0.5), [lot(j + 7, c * 3 + 1), lot(j + 11, c * 3 + 2), lot(j + 13, c * 3 + 5)]), to = world(has, r.x, r.y), d = gapOf(p[j]!, to); sets.push({ who: j, t, kind }); dashes[j] = { from: t + r.waits, until: t + r.waits + r.takes, x: to.x, z: to.z, top: clamp((d / Math.max(0.6, r.takes)) * 1.5, 3, 8.4) }; }
      } }
    if (others && n % 4 === 0) { const all = Array.from({ length: 10 }, (_, k) => has * 11 + 1 + k); // the three or four nearest find a place where the ball can reach them
      for (const j of all) { if (j % 12 !== (n >> 2) % 12) continue; const o = steps3[j]!; if (sent(j) || j === whose.who || dashes[j] || rank[j]! > 4 || far[j]! > 30) { o.go = [0, 0]; continue; } const w = shape(has as 0 | 1, j % 11, SL[has]![j % 11]!, slow, ownE[has]!, t); o.go = open({ x: along(has, w.x), y: has ? 34 - w.z : w.z + 34 }, carrier, others, all.filter((i) => i !== j && !sent(i) && far[i]! < 40).map(spot), o.go); } }
    for (let i = 0; i < 22; i++) {
      const side = (i < 11 ? 0 : 1) as 0 | 1, slot = i % 11, me = p[i]!, own = side === has ? 1 : 0, sl = SL[side]![slot]!; while (turnOf[i]! < mine[i]!.length && t > mine[i]![turnOf[i]!]!.free) turnOf[i]!++; const q = mine[i]![turnOf[i]!];
      let target = line ? lineUp(side, slot, sl, side === line.side) : shape(side, slot, sl, own ? slow : calm, ownE[side]!, t), stiff = slot === 0 ? 2 : line ? 1.45 : 1.15 + 0.3 * haste, pull = slot === 0 ? 5 : line ? 5.2 : 3.9 + 0.7 * haste, top = line ? 7.6 : 7.4, ax = 0, az = 0, led = false; const gone = P.off.get(i), place = set?.spots[i], held = !!place && slot > 0, brick = held && set!.wall.has(i);
      if (held) { const go = t > set!.kick + (set!.kind === "corner" ? -0.35 : set!.runner === i ? -RUN_UP.lead : 0.04) && !brick; target = go ? set!.runs[i] ?? place! : place!; stiff = go ? 1.9 : brick ? 2.6 : 1.7; pull = go ? 5.6 : 4.8; top = go ? 7.2 : clamp((len(target.x - me.x, target.z - me.z) / Math.max(0.6, set!.kick - t - 1.2)) * 1.15, 1.7, 6.8); } // nobody goes before the ball is struck, except at a corner
      if (gone !== undefined && t > gone) { target = me.z > -34 ? { x: clamp(me.x, 9, 16), z: -36.4 } : { x: me.x, z: -36.4 }; stiff = 0.9; pull = 3; top = 2.9; led = true; } else if (leaving.some((w) => w.i === i && t >= w.from && t < w.at)) { // jogs to the nearest line; nobody comes on before he is over it
        const w = leaving.find((q) => q.i === i && t >= q.from && t < q.at)!, left = Math.max(0.25, w.at - 0.2 - t), dz = (me.z >= 0 ? 35.1 : -35.1) - me.z, v = clamp(dz / left, -5.4, 5.4); ax = (clamp(-me.x * 0.02, -0.5, 0.5) - me.vx) * 2; az = (v - me.vz) * 2.4; stiff = 0; pull = 4; top = 5.6; led = true;
      } else if (falls && i === s.star) { target = { x: me.x, z: me.z }; stiff = 1.8; led = true; }
      if (led) { /* off the pitch, or on the grass */ } else if (F && i === F.victim && t >= s.shot && t < s.shot + LYING) { target = bedOf(F.hit, shove(F)); stiff = 2.4; pull = 8; led = true; } // on the ground
      else if (F && i === F.offender && t > s.shot - 6 && t < s.shot + 1.1) { // arrives where the other man will be, then cannot stop at once
        const v = p[F.victim]!, left = s.shot - t; led = true; top = TOP;
        if (left > 0.02) { const at = acts[P.ends[k]!]!.to, trust = ease((left - 0.25) / 0.9), dx = mixv(v.x + v.vx * left, at.x, trust) + F.beside.x - me.x, dz = mixv(v.z + v.vz * left, at.z, trust) + F.beside.z - me.z, g = 3 / Math.max(0.16, left) ** 2; ax = (dx - me.vx * left) * g; az = (dz - me.vz * left) * g; stiff = 0; pull = 9; }
        else { target = { x: F.by.x + F.by.vx * 0.32, z: F.by.z + F.by.vz * 0.32 }; stiff = 2.2; pull = 7; }
      } else if (whistle && slot > 0) { top = 2.6; stiff = 0.8; pull = 2.6; } // the whistle has gone
      const guards = slot === 0 && side !== s.side && !F && !(s.offside && !s.goal); if (guards && !led && t > s.shot - clamp(1.2 + (51.3 - Math.abs(me.x)) / 3.8, 1.8, 5)) dropped = k; // from high up he needs longer to be back on his line, and must be standing when it is struck
      const beatenNow = guards && (dropped === k || t > s.shot - 1.8);
      if (stopping?.who === i) led = true; // in the middle of a save: only that moves him
      if (!led && D && D.foe === i && !line && !held) { // backs off in front of him, side on, goes the wrong way and is passed
        const a = foeAt(D.q, t), b = foeAt(D.q, t + 0.04), vx = (b.x - a.x) / 0.04, vz = (b.z - a.z) / 0.04, w = ease((t - D.at + 1.9) / 0.6), d = len(a.x - me.x, a.z - me.z), k = Math.min(1, (7.2 / Math.max(0.1, d * 2.6))); ax = 4.6 * ((a.x - me.x) * 2.6 * k + vx * (0.5 + 0.5 * w) - me.vx); az = 4.6 * ((a.z - me.z) * 2.6 * k + vz * (0.5 + 0.5 * w) - me.vz); stiff = 0; pull = 7.6; top = 7.6; led = true;
        const he0 = p[D.q.who]!, n0 = sidesOf(D.q).out, c = len(me.x - he0.x, me.z - he0.z), aside0 = (he0.x - me.x) * n0.x + (he0.z - me.z) * n0.z; if (c < 2 && t > D.at - 1 && aside0 < 1.25) { const f = (1.25 - aside0) * 9 * (1 - ease((c - 1.2) / 0.8)); ax -= n0.x * f; az -= n0.z * f; }
        /* two bodies never share the same grass: whoever would run into him gives way in time */ const rx = me.x - he0.x, rz = me.z - he0.z, wx = me.vx - he0.vx, wz = me.vz - he0.vz, w2 = wx * wx + wz * wz, soon = w2 > 0.05 ? clamp(-(rx * wx + rz * wz) / w2, 0, 0.8) : 0, mx = rx + wx * soon, mz = rz + wz * soon, miss = len(mx, mz); if (miss < 1.15) { const g = Math.min(16, (2.4 * (1.15 - miss)) / Math.max(0.2, soon) ** 2), ux = miss > 0.12 ? mx / miss : -n0.x, uz = miss > 0.12 ? mz / miss : -n0.z; ax += ux * g; az += uz * g; pull = 9; } } // sold the wrong way: his weight goes to the other side
      if (!led && q && !(q.by === "hands" && t < q.recv) && !(held && t < set!.kick && q.free > set!.kick + 0.1) && !(line && t < line.until - 0.2 && q !== q0 && q !== after)) {
        if (t >= q.recv) {
          const span = Math.max(1e-6, q.free - q.recv), u = clamp((t - q.recv) / span, 0, 1), mean = gapOf(q.from, q.to) / span, m0 = q.by === "feet" && mean > 0.05 ? entry(q) / mean : 1, m1 = q.by === "feet" ? 0.8 : 1, up = q.by === "hands" ? Math.max(q.recv + 0.4, saves.get(scenes.findIndex((x) => x.arrives === q.recv))?.until ?? 0) : 0, w = q.by === "hands" ? ease((t - up) / Math.max(0.4, q.free - up - 0.65)) : q.by === "still" ? u ** 1.25 : m0 * (u ** 3 - 2 * u * u + u) + 3 * u * u - 2 * u ** 3 + m1 * (u ** 3 - u * u), dw = q.by === "feet" ? m0 * (3 * u * u - 4 * u + 1) + 6 * u - 6 * u * u + m1 * (3 * u * u - 2 * u) : 1; target = { x: mixv(q.from.x, q.to.x, w), z: mixv(q.from.z, q.to.z, w) }; const bow = q.bend ?? 0, line0 = towards(q.from, q.to); if (bow) { target.x -= line0.z * bow * Math.sin(Math.PI * u); target.z += line0.x * bow * Math.sin(Math.PI * u); } stiff = q.by === "hands" ? 3 : q.by === "feet" && !firm.has(q) ? 4.2 : 5.5; pull = q.by === "feet" && !firm.has(q) ? 6 : 9; top = TOP; led = true;
          if (q.past) { const a = manAt(q, t), b = manAt(q, t + 0.02), c0 = manAt(q, t - 0.02), vx = (b.x - c0.x) / 0.04, vz = (b.z - c0.z) / 0.04; ax = 9.2 * vx + 21 * (a.x - me.x); az = 9.2 * vz + 21 * (a.z - me.z); ax += (b.x - 2 * a.x + c0.x) / 0.0004 - 9.2 * me.vx; az += (b.z - 2 * a.z + c0.z) / 0.0004 - 9.2 * me.vz; stiff = 0; pull = 9.4; }
          const left = q.free - t; if (q.past) { /* on the way past a man */ } else if (firm.has(q) && left > 0.05) { const g = 2 / (left * left); ax = (q.to.x - me.x - me.vx * left) * g; az = (q.to.z - me.z - me.vz * left) * g; stiff = 0; } // in stride, so that he strikes it exactly there
          else if (q.by !== "hands") { const v = mean * dw, d = line0, b = (bow * Math.PI * Math.cos(Math.PI * u)) / span; ax = 2 * stiff * (d.x * v - d.z * b); az = 2 * stiff * (d.z * v + d.x * b); } // keep pace with the ball rather than chase it
        } else if (q.lurk && t < acts[index.get(q)! - 1]!.free - 0.16) { const d = gapOf(me, q.lurk); if (!line && acts[index.get(q)! - 1]!.free - t < 1.6 + d / 2.4) { target = q.lurk; stiff = 1.5 + clamp((d - 3) / 6, 0, 0.7); pull = 5; top = 6.4; led = true; } // close enough to read it, far enough off the line to be overlooked
        } else if (q.recv - t < Math.max(runners.has(index.get(q)!) ? 16 : 9, Math.min(15, 1.6 + gapOf(me, q.from) / 5.4)) + inHand(index.get(q)!)) { // from the other end of the pitch he sets off earlier
          const left = q.recv - t, spare = inHand(index.get(q)!), due = spare ? Math.max(left * 0.6, left - spare) : left, run = firm.has(q) ? ease((len(me.vx, me.vz) - 2.5) / 2.5) : 0, u = towards(me, q.to), far = Math.min(4, len(me.vx, me.vz) * (q.free - q.recv) * 0.9), dx = mixv(q.from.x, q.to.x - u.x * far, run) - me.x, dz = mixv(q.from.z, q.to.z - u.z * far, run) - me.z, need = len(dx, dz) / due;
          /* A ball played beyond the last line: he waits level with it, times his run, and is past it only once the ball is struck. */
          const k0 = index.get(q)! - 1, from = acts[k0]!, wrong = runners.get(k0 + 1), free = from.free - t, ahead = along(side, q.from.x), lim = Math.max(52.5, along(side, from.to.x) + BOOT, deepest[side]!) + (wrong ? wrong.over + 0.45 : -0.45), wait = free > 0 && from.who >= 0 && (from.who < 11 ? 0 : 1) === side && !(from.by === "still" && (from.who % 11 === 0 || (set && set.kind === "corner"))) && (wrong || (ahead > lim && ahead > 52.5));
          if (k0 > 0 && t < acts[k0 - 1]!.free && acts[k0 - 1]!.who >= 0 && (acts[k0 - 1]!.who < 11 ? 0 : 1) === side && acts[k0 - 1]!.by !== "still" && ahead > limit && along(side, me.x) + (side ? -me.vx : me.vx) * 0.5 > limit - 1.4) { /* the ball is still two passes away: he may not stand beyond the last line for the one in between */ }
          else if (wait && free < Math.max(3.6, 1.2 + len(lim - along(side, me.x), (q.from.z - me.z) * 0.8) / 5.6)) { // across the pitch counts as much as up it
            const T = Math.max(0.35, q.recv - from.free), rest = clamp((ahead - lim) / T, wrong ? 2 : 0, wrong ? 4.6 : set ? 3.2 : 6.6), at = world(side, lim, 0).x, dz = q.from.z - me.z, w = Math.max(clamp(free / (free + T), 0, 1), 1 - (2.6 * T) / Math.max(0.01, Math.abs(dz))) /* the way across is done before the ball is struck */, l = Math.max(0.2, free), g = 6 / (l * l), vz = clamp((dz * (1 - w)) / T, -4, 4), arrive = (d0: number, v0: number, v1: number) => g * (d0 - ((2 * v0 + v1) * l) / 3);
            ax = arrive(at - me.x, me.vx, (side ? -1 : 1) * rest); az = arrive(dz * w, me.vz, vz); if (!wrong) { const over = along(side, me.x) + (side ? -me.vx : me.vx) * 0.2 - lim; if (over > 0 && free > 0.25) ax -= (side ? -1 : 1) * over * 12; } pull = 7.4; top = TOP; led = true; stiff = 0;
          } else if (wait) { /* keeps his place in the team until the move is on */ }
          else if (need > 2.2 || left < 3.5) { // comes in already moving the way he will carry it
            const d = q.run ?? (q.past ? sidesOf(q).way : towards(q.from, q.to)), v = q.past ? 3.4 : q.by === "touch" ? q.pace! : firm.has(q) ? Math.min(4.6, gapOf(q.from, q.to) / (q.free - q.recv)) * (gapOf(q.from, q.to) > 0.5 ? 0.85 : 0) : entry(q), l = Math.max(0.24, left), f = Math.min(1, TOP / Math.max(0.01, need)), fast = ease((need - 3) / 2.5), g = 6 / (l * l), arrive = (d0: number, v0: number, v1: number) => g * (d0 - ((2 * v0 + v1) * l) / 3);
            ax = mixv(arrive(dx, me.vx, d.x * v), ((dx / due) * f - me.vx) * 6, fast); az = mixv(arrive(dz, me.vz, d.z * v), ((dz / due) * f - me.vz) * 6, fast); pull = 7.4; top = TOP; led = true; stiff = 0;
            if (q.by === "still" && fast > 0) { const D = Math.max(0.01, len(dx, dz)), go = Math.min(TOP, D / Math.max(0.25, due - 0.6), Math.sqrt(v * v + 4.6 * D)) / D; ax = mixv(arrive(dx, me.vx, d.x * v), (dx * go - me.vx) * 6, fast); az = mixv(arrive(dz, me.vz, d.z * v), (dz * go - me.vz) * 6, fast); } } // a dead ball is not run past: he brakes into his run-up
        }
      }
      if (!led && q0.meant?.who === i && t > q0.free - 0.5 && after && t < after.recv + 0.15) { const d = towards(q0.meant.at, after.from), g = Math.max(0, gapOf(q0.meant.at, after.from) - 1.7); target = plus(q0.meant.at, d, Math.min(g, 3.4)); stiff = 1.9; pull = 5.4; top = 6.4; led = true; }
      if (!led && s.goal && t > s.shot + 0.5 && t < s.end && !line) {
        const hero = p[s.star]!; if (i === s.star) { target = { x: Math.sign(s.mouth.x) * 43, z: (s.spot.z >= 0 ? 1 : -1) * 27 }; stiff = 1; pull = 4.5; top = 6.4; }
        else if (side === s.side && slot > 0) { const a = slot * 1.9, r = 1.7 + (slot % 3) * 0.5; if (len(hero.x - me.x, hero.z - me.z) < 48) target = { x: hero.x + Math.cos(a) * r, z: hero.z + Math.sin(a) * r }; stiff = 0.95; top = 6.6; }
      } else if (!led && !own && slot > 0 && !gap && !whistle && !line && !held) {
        // One man presses the ball, a second covers him, the rest hold their line and pick up whoever comes near their own goal.
        const gx = side ? 52.5 : -52.5, d = far[i]!, r = rank[i]!, w = (r === 0 ? 0.96 : r === 1 ? 0.6 : 0.12) * Math.exp(-((d / (r === 0 ? 15 + 6 * haste : 12 + 4 * haste)) ** 2)), gd = len(gx - ball.x, ball.z) || 1, ux = (gx - ball.x) / gd, uz = -ball.z / gd, off1 = r === 0 ? 1.75 : r === 1 ? 4.2 : 7;
        const near = ease((ballA - 64) / 14) * (1 - w); let mark: Man3 | null = null, best = 10; if (near > 0.05) for (let j = has * 11 + 1; j < has * 11 + 11; j++) { if (sent(j) || rank[j] === 0) continue; const o = p[j]!, c = len(o.x - target.x, o.z - target.z); if (c < best) { best = c; mark = o; } }
        if (mark) { const m = len(gx - mark.x, mark.z) || 1, k = near * 0.72; target = { x: mixv(target.x, mark.x + ((gx - mark.x) / m) * 1.5, k), z: mixv(target.z, mark.z - (mark.z / m) * 1.5, k) }; }
        /* the ball has gone past him: whoever belongs behind it runs back before he does anything else */ const goes = t > q0.free && after && after.who >= 0 && (after.who < 11 ? 0 : 1) === has ? Math.max(ballA, along(has, after.from.x)) : ballA, past = goes + 1.5 - along(has, me.x), back = sl.line === "F" && sl.role === "CF" ? 0 : ease((past - 0.5) / 5) * (1 - w), /* the back line and whoever is near sprint; wingers and the man behind the striker come back at a run */ hurry = sl.line === "D" ? 1 : sl.line === "M" && sl.role !== "AM" ? 0.62 : 0.4;
        if (sl.line === "D") target.x = world(side, 105 - mixv(along(has, target.x), hold[side]! + (sl.role === "LCB" || sl.role === "CB" ? 0 : -0.4), 0.9), 0).x;
        target = { x: mixv(target.x, ball.x + ux * off1, w), z: mixv(target.z, ball.z + uz * off1 + (r === 1 ? (me.z > ball.z ? 2 : -2) : 0), w) }; stiff = 1.25 + w * 1.5 + near * 0.35; pull = 4.2 + w * 2.6 + near;
        /* On the man with the ball: he goes with him, step for step, and does not stand and look. */
        if (r < 2 && q0.who >= 0 && t >= q0.recv && t <= q0.free && q0.by === "feet") { const c = p[q0.who]!, on = ease((r ? 5 - d : 7.5 - d) / 3.5) * (r ? 0.6 : 1); ax = 2 * stiff * c.vx * on; az = 2 * stiff * c.vz * on; stiff += 0.5 * on; pull += 1.4 * on; }
        if (back > 0.02) { const a = along(has, target.x), need = Math.min(97, goes + (sl.line === "D" ? 6 : 3)); if (a < need) target.x = world(side, 105 - mixv(a, need, back), 0).x; stiff = Math.max(stiff, 1.3 + 0.7 * back); pull = Math.max(pull, 4.2 + back); top = Math.max(4.2, Math.min(top, 4.2 + 3.6 * back * Math.max(hurry, ease((14 - d) / 6)))); }
        if (trap && along(has, target.x) > hold[side]!) { target.x = world(side, 105 - hold[side]!, 0).x; stiff = 2.6; pull = 6.4; top = 8; } // they step up together and leave him beyond them
        else if (sl.line === "D" && q0.out !== "shot" && t > q0.free && hold[side]! > along(has, me.x) + 2.5) { const u = ease((hold[side]! - along(has, me.x) - 2.5) / 6); stiff = Math.max(stiff, 1.7 + 0.3 * u); pull = Math.max(pull, 3.6 + 2.6 * u); top = 4.6 + 3.7 * u; } // the ball is over them: turn and run
      } else if (!led && beatenNow && s.gk) { // sets himself behind the line of the ball in good time; the save itself begins from there
        target = t < s.shot - 2.6 ? { x: Math.sign(s.mouth.x) * 51.3, z: s.gk.wait.z * 0.6 } : t < s.shot + 0.1 ? s.gk.wait : s.gk.near; stiff = t < s.shot ? 3 : 6; pull = 9;
      } else if (!led && beatenNow && t < s.arrives + 1.6) { // it goes wide or over: he covers his goal and watches it past
        const from = acts[P.ends[k]!]!.to, reach = (51.3 - Math.abs(from.x)) / Math.max(0.5, Math.abs(s.mouth.x) - Math.abs(from.x)), cross = mixv(from.z, s.mouth.z, clamp(reach, 0, 1)), sign = Math.sign(s.mouth.z) || 1, far = Math.abs(cross), way = Math.sign(cross) || sign, end = way * clamp(far - 1.9, -1.2, 3.1), ready = clamp((from.z * 1.2) / Math.max(1.2, 52.5 - Math.abs(from.x)), -2.2, 2.2), can = 2.6 * (s.arrives - s.shot);
        const set = t < s.shot - 0.05; target = { x: (side ? 1 : -1) * (s.kind === "penalty" ? 52.2 : 51.3), z: set ? end + clamp(ready - end, -can, can) : end }; stiff = set ? 3 : 5.5; pull = 8; }
      const o3 = steps3[i]!, go3 = own && !quiet && !led ? o3.go : ([0, 0] as const); { const w = EASE3; o3.x += (go3[0] * (side ? -1 : 1) - o3.x) * w; o3.z += (go3[1] * (side ? -1 : 1) - o3.z) * w; }
      if (!own || led || quiet) { if (dashes[i]) { dashes[i] = null; rested[i] = t + 1.2; } }
      else if (slot > 0 && !held) { const r = dashes[i], [on1, out1] = sl.role === "CF" ? [leans(he[i]!)[0], 0] : leans(he[i]!), w1 = ownE[side]!; target = { x: target.x + o3.x + (side ? -1 : 1) * on1 * w1, z: clamp(target.z + o3.z + Math.sign(target.z || 1) * out1 * w1 * Math.min(1, Math.abs(target.z) / 8), -32.5, 32.5) }; if (r && t >= r.from) { const w = 1 - ease((t - r.until - 0.3) / 2.2); if (t < r.until) { target = { x: r.x, z: r.z }; stiff = 2.6; pull = 5.8; top = r.top; } else if (w > 0) target = { x: mixv(target.x, r.x, w), z: mixv(target.z, r.z, w) }; else { dashes[i] = null; rested[i] = t + 0.8; } } }
      /* the rules: nobody waits beyond the last man but one, and the other side keeps its distance from a ball that lies still */
      if (own && slot > 0 && !led && !line && !(set && set.kind === "corner") && !(trap && i === trap.who)) { const a = along(side, target.x), lim = limit - 1.1 - Math.max(0, side ? -me.vx : me.vx) * 0.42; if (a > lim) { target = { x: world(side, lim, 0).x, z: target.z }; const u = ease((along(side, me.x) - lim) / 5); if (u) { stiff = Math.max(stiff, 1.7 + 0.9 * u); pull = Math.max(pull, 3.2 + 3 * u); top = Math.max(3.4, Math.min(top, 3.4 + 4 * u)); } } }
      if (dead && side !== dead.side && led && slot > 0 && !(gone !== undefined && t > gone)) { const mx = me.x - dead.at.x, mz = me.z - dead.at.z, md = len(mx, mz) || 1; if (!dead.goal && md < TEN + 0.3) { ax += (mx / md) * (TEN + 0.6 - md) * 14; az += (mz / md) * (TEN + 0.6 - md) * 14; } }
      if (dead && side !== dead.side && !brick && !led) { const o = held ? target : me; if (dead.goal) { const a = along(side, o.x); if (a > 87.4 && Math.abs(o.z) < 21) { target = { x: world(side, 86.6, 0).x, z: target.z }; stiff = 2.2; pull = 5.6; top = 7.6; } } else if (slot > 0 || !held) { const dx = target.x - dead.at.x, dz = target.z - dead.at.z, d = len(dx, dz) || 1, mx = me.x - dead.at.x, mz = me.z - dead.at.z, md = len(mx, mz) || 1; if (d < TEN + 0.35) target = { x: dead.at.x + (dx / d) * (TEN + 0.4), z: dead.at.z + (dz / d) * (TEN + 0.4) }; if (md < TEN + 0.1) { target = { x: dead.at.x + (mx / md) * (TEN + 0.8), z: dead.at.z + (mz / md) * (TEN + 0.8) }; stiff = 2.3; pull = 5.6; top = Math.max(top, 6.8); } } }
      if (stiff) {
        let ux = (stiff / 2) * (target.x - me.x), uz = (stiff / 2) * (target.z - me.z); const want = len(ux, uz);
        /* Effort: a man who is not needed at once walks a few metres, jogs ten, and runs only when he is far out of place or the ball is near. */
        if (!led && !line && !held && !dead && stiff < 1.7) { const h = haste; const d = len(target.x - me.x, target.z - me.z), near = Math.exp(-((far[i]! / 16) ** 2)); const easy = EFFORT.easy * (1 - 0.6 * h); top = Math.min(top, EFFORT.walk + 1.3 * h + (EFFORT.more + 0.14 * h) * Math.max(0, d - easy) + near * (EFFORT.near + 1.6 * h)); pull = Math.min(pull, EFFORT.push + 1.1 * h + near * 1.6 + 0.12 * Math.max(0, d - easy)); if (own && slot > 0 && !dashes[i]) { const left = ballA - along(side, me.x), joins = ballA > 50 ? (sl.line === "F" ? 3 : sl.line === "M" && !dashes[i] ? 1.9 : 0) * ease((left - 1) / 11) * ease((ballA - 50) / 14) : 0; top = Math.min(top, 3.3 + 0.6 * ease((ballA - 48) / 26) + joins); } /* while his own back line has it he walks and jogs up; once the attack runs away from them, forwards and midfielders go after it */ }
        /* In real matches a midfielder follows an attack at a jog, a winger comes back without sprinting and a striker walks, unless the ball is near. */ if (!led && !line && !held && !dead && !dashes[i] && !trap && slot > 0) { const c = PACES[PLACE[sl.role] ?? ""]?.[own ? 0 : 1]; if (c) top = Math.min(top, mixv(top, c, ease((far[i]! - 9) / 5))); }
        if (want > top) { ux *= top / want; uz *= top / want; } ax += 2 * stiff * (ux - me.vx); az += 2 * stiff * (uz - me.vz);
      }
      const pair = (!!T && (i === T.w || i === T.h)) || (!!D && D.foe >= 0 && (i === D.foe || i === D.q.who)), met = F && t > s.shot - 2.4 && t < s.shot + 1.1 && (i === F.victim || i === F.offender);
      if (!brick) for (let j = 0; j < 22; j++) if (j !== i && i !== lying && !(met && (j === F!.victim || j === F!.offender))) { const o = p[j]!, dx = me.x - o.x, dz = me.z - o.z; const near2 = dx * dx + dz * dz; if (own && !led && !quiet && near2 < 36 && slot && j % 11 && (j < 11 ? 0 : 1) === side && near2 > 0.01) { const d = Math.sqrt(near2), f = (6 - d) * 1.2; ax += (dx / d) * f; az += (dz / d) * f; } /* two of a side do not take the same grass */
        /* He sees who is coming: if the two would run into each other within a second, both bend a little to their own side. A man on his way to the ball, or with it, keeps his line and leaves it to the other. */
        if (near2 < 49 && near2 > 1e-4 && !(pair && (j === T?.w || j === T?.h || j === D?.foe || j === D?.q.who))) { const wx = me.vx - o.vx, wz = me.vz - o.vz, w2 = wx * wx + wz * wz, soon = w2 > 0.2 ? -(dx * wx + dz * wz) / w2 : 0; if (soon > 0.02 && soon < 1.15) { const mx = dx + wx * soon, mz = dz + wz * soon, miss = len(mx, mz); if (miss < SHOULDERS) { const w = Math.sqrt(w2), g = Math.min(8, (2.2 * (SHOULDERS - miss)) / Math.max(0.22, soon) ** 2) * (led ? 0.2 : 1), a0 = miss > 0.12 ? mx / miss : -wz / w, b0 = miss > 0.12 ? mz / miss : wx / w; ax += a0 * g; az += b0 * g; pull = Math.max(pull, Math.min(6, g + 1)); } } }
        if (near2 > 5.76) continue; const d = len(dx, dz), wild = (s.how === "flip" || s.how === "dive") && j === s.star && t > s.shot - 1.4 && t < s.shot + LYING, room = j === lying || wild ? 2.4 : pair && (j === T?.w || j === T?.h || j === D?.foe || j === D?.q.who) ? 0.95 : D && D.foe >= 0 && j === D.q.who && t > D.at - 1.5 ? 2.4 : set ? 0.85 : 1.25; if (d < room && d > 0.001) { const f = (room - d) * 9 * (led ? 0.25 : 1); ax += (dx / d) * f; az += (dz / d) * f; } }
      if (L && ld && !wall3?.has(i) && i !== q0.who && !(after && i === after.who) && !(slot === 0 && side !== s.side && q0.out === "shot") && !(F && (i === F.offender || i === F.victim))) { const foe = side !== (q0.who < 11 ? 0 : 1), /** Anyone nearer than a metre would reach the ball with a leg. */ room = q0.out === "pass" ? (foe ? 1.2 : 1.5) : 1.05, rx = me.x - L.a.x, rz = me.z - L.a.z, u = rx * ld.x + rz * ld.z, w = rx * -ld.z + rz * ld.x; if (u > -0.3 && u < ll + 0.5 && Math.abs(w) < room && (!L.high || u < 11 || u > ll - 12)) { const f = (room - Math.abs(w)) * 20 * (w >= 0 ? 1 : -1); ax += -ld.z * f; az += ld.x * f; pull = Math.max(pull, 6); }
        /* he sees it struck and goes for it; most of the time it is past him by then */
        else if (foe && q0.out === "pass" && slot > 0 && !led && after && t > q0.free + 0.16 && u > 2 && u < ll - 1 && Math.abs(w) < 4.5 && ((t - q0.free) / Math.max(0.1, after.recv - q0.free)) * ll < u + 0.5) { const go = Math.min(4.6, (Math.abs(w) - 1.15) * 3) * (w >= 0 ? -1 : 1), vw = me.vx * -ld.z + me.vz * ld.x, f = (go - vw) * 4; ax += -ld.z * f; az += ld.x * f; pull = Math.max(pull, 6); top = Math.max(top, 6.5); } }
      const bed = beds[k]; if (bed && i !== bed.who && t > s.shot + 0.8 && t < s.shot + LYING + 0.6) { const dx = me.x - bed.x, dz = me.z - bed.z, d = len(dx, dz) || 1, out = (me.vx * dx + me.vz * dz) / d, least = Math.min(1.6, (1.7 - d) * 2.5); if (d < 1.9 && out < least) { const g = (least - out) * 7; ax += (dx / d) * g; az += (dz / d) * g; pull = Math.max(pull, 7); }
        const v = len(me.vx, me.vz); if (v > 0.6) { const ux = me.vx / v, uz = me.vz / v, ahead = -(dx * ux + dz * uz), off = dx * -uz + dz * ux; if (ahead > -0.3 && ahead < 4.5 && Math.abs(off) < 1.5) { const f = (1.5 - Math.abs(off)) * 14 * (off >= 0 ? 1 : -1) * Math.min(1, v / 2); ax += -uz * f; az += ux * f; pull = Math.max(pull, 7); } } } // seen early, so he bends his run round the man on the grass
      if (brick) for (const j of set!.wall) if (j !== i) { const o = p[j]!, dx = me.x - o.x, dz = me.z - o.z, d = len(dx, dz); if (d < 0.5 && d > 0.001) { const f = (0.5 - d) * 26; ax += (dx / d) * f; az += (dz / d) * f; } }
      /* legs: pushing off fades with speed, braking and turning have their own limits, and no push appears at once */
      const v = len(me.vx, me.vz); if (v > top) { ax -= (me.vx / v) * (v - top) * 8; az -= (me.vz / v) * (v - top) * 8; }
      if (v > 0.4) { const hx = me.vx / v, hz = me.vz / v; let f = ax * hx + az * hz, l = ax * -hz + az * hx; const go = Math.min(pull, LEGS.start * (1 - v / LEGS.fastest)), stop = Math.min(pull, LEGS.brake), turn = Math.min(pull, LEGS.turn); f = clamp(f, -stop, go); l = clamp(l, -turn, turn); const e = len(f / (f > 0 ? Math.max(0.5, go) : stop), l / turn); if (e > 1) { f /= e; l /= e; } ax = hx * f - hz * l; az = hz * f + hx * l; }
      else { const a = len(ax, az), m = Math.min(pull, LEGS.start); if (a > m) { ax *= m / a; az *= m / a; } }
      const soft = SOFT; me.ax += (ax - me.ax) * soft; me.az += (az - me.az) * soft; me.vx += me.ax * dt; me.vz += me.az * dt; const quick = len(me.vx, me.vz); if (quick > LEGS.limit) { me.vx *= LEGS.limit / quick; me.vz *= LEGS.limit / quick; }
      if (F && t < s.shot) { if (i === F.victim) Object.assign(F.hit, { x: me.x, z: me.z, vx: me.vx, vz: me.vz }); else if (i === F.offender) Object.assign(F.by, { x: me.x, z: me.z, vx: me.vx, vz: me.vz }); }
    }
    /* the save: solved once, from where he stands and how he moves at that instant, and from then on he is exactly where it takes him */
    { const g = scenes[k]!.gk, at = g ? g.meets - g.begin : Infinity, who = (1 - scenes[k]!.side) * 11; if (g && t >= at && !saves.has(k) && t < g.meets - 0.05) {
        const me = p[who]!, face = Math.atan2(-g.into.x, -g.into.z), lat = (g.to.x - me.x) * Math.cos(face) - (g.to.z - me.z) * Math.sin(face), kind = fits(g.kind, Math.abs(lat), g.to.y), slow = Math.min(1, 1.2 / Math.max(0.01, len(me.vx, me.vz))), goal = !g.held && scenes[k]!.goal, dep = -(g.to.x - me.x) * g.into.x - (g.to.z - me.z) * g.into.z, d2 = goal ? clamp(dep, 0.12, 0.4) : dep, tryFor = (part: number) => solveSave({ key: k, kind, hands: kind === g.kind ? g.hands : 2, held: g.held, begin: g.meets - t, x: me.x, z: me.z, vx: me.vx * slow, vz: me.vz * slow, face, side: lat >= 0 ? 1 : -1, to: goal ? { x: me.x + Math.cos(face) * lat * part - g.into.x * d2, y: 0.5 + (g.to.y - 0.5) * part, z: me.z - Math.sin(face) * lat * part - g.into.z * d2 } : g.to, into: g.into, stays: g.stays });
        /* A shot he cannot get to: he goes as far as his legs take him in that time, and no further. */ let play = tryFor(1); if (goal) for (let part = 0.85; play.top > 4.6 && part > 0.4; part -= 0.15) play = tryFor(part);
        stopping = { who, scene: k, at: t, until: t + play.seconds, meets: g.meets, kind, hands: g.hands, held: g.held, goal, face, off: Math.abs(lat), play }; saves.set(k, stopping); const hold = acts.find((q) => q.by === "hands" && q.recv === scenes[k]!.arrives); if (hold) hold.from = { ...play.end };
      }
      if (stopping && t <= stopping.until) { const me = p[stopping.who]!, a = poseAt(stopping.play, t - stopping.at).pelvis, b = poseAt(stopping.play, t - stopping.at + dt).pelvis; Object.assign(me, { x: a[0], z: a[2], vx: (b[0] - a[0]) / dt, vz: (b[2] - a[2]) / dt, ax: 0, az: 0 }); } }
    for (let i = 0; i < 22; i++) { const me = p[i]!; X[n * 22 + i] = me.x; Z[n * 22 + i] = me.z; me.x += me.vx * dt; me.z += me.vz * dt; }
  }
  /** Smooth curve through the walked positions, with its exact speed. */
  const read = (t: number, i: number, out: Man3) => {
    const f = clamp(t * HZ, 1, steps - 3), n = Math.floor(f), u = f - n; let lo = 0, hi = steps - 1; for (const c of cuts.get(i) ?? []) if (f < c - 1e-6) { hi = c - 1; break; } else lo = c;
    const at = (k: number) => clamp(k, lo, hi) * 22 + i, a = at(n - 1), b = at(n), d = at(n + 1), e = at(n + 2);
    const c = (a: number, b: number, d: number, e: number) => 0.5 * (2 * b + (d - a) * u + (2 * a - 5 * b + 4 * d - e) * u * u + (3 * b - a - 3 * d + e) * u ** 3), dc = (a: number, b: number, d: number, e: number) => 0.5 * HZ * (d - a + 2 * (2 * a - 5 * b + 4 * d - e) * u + 3 * (3 * b - a - 3 * d + e) * u * u);
    out.x = c(X[a]!, X[b]!, X[d]!, X[e]!); out.z = c(Z[a]!, Z[b]!, Z[d]!, Z[e]!); out.vx = dc(X[a]!, X[b]!, X[d]!, X[e]!); out.vz = dc(Z[a]!, Z[b]!, Z[d]!, Z[e]!); return out;
  };
  const look = (t: number, i: number): Man3 => read(t, i, { x: 0, z: 0, vx: 0, vz: 0 });

  /* where the ball really meets each man: a boot's length ahead of him */
  const missed = acts.map(() => 0), meet = () => acts.forEach((q, k) => {
    const n = acts[k + 1], s = q.out === "shot" ? scenes.find((x) => x.shot === q.free) : undefined, goes = s ? s.mouth : q.land ?? n?.from ?? q.to, put = (v: V2, y: number): P3 => ({ x: v.x, y, z: v.z });
    if (q.who < 0) { q.a = q.b = put(q.from, q.y ?? R); return; }
    if (q.by === "gloves") { q.a = q.b = { ...scenes.find((x) => x.arrives === q.recv)!.mouth }; return; }
    // A cross that is blocked needs as long to get to him as a ball that is struck hard: he may stand further off than was drawn up.
    if (q.by === "touch" && q.how === "foot" && q.out === "loose" && acts[k - 1]) { const l = acts[k - 1]!; for (let i = 0; i < 3; i++) q.recv = q.free = on(l.free + Math.max(0.19, gapOf(l.b, look(q.recv, q.who)) / 21)); }
    const a = look(q.recv, q.who), b = look(q.free, q.who), out = towards(b, goes);
    if (q.tackle) { const l = acts[k - 1]!.b, d = gapOf(l, b); q.a = q.b = put(plus(l, towards(l, b), clamp(d - 0.6, 0.05, 0.5)), R); missed[k] = Math.max(0, d - 1.05) * 2; return; } // the ball lies between them; his leg is as long as it is
    if (q.by === "touch") { q.a = q.b = put(plus(b, out, q.how === "head" ? 0.2 : q.how === "dive" ? 1.25 : q.how === "flip" ? -0.3 : BOOT), q.y!); missed[k] = gapOf(b, q.to); return; }
    if (q.by === "still") { const prev = acts[k - 1]!; q.a = q.b = put(prev.land ?? prev.to, R); missed[k] = Math.max(0, gapOf(plus(q.b, out, -BOOT), b) - 0.12) * 2; return; }
    if (q.by === "hands") { q.a = { ...scenes.find((x) => x.arrives === q.recv)!.mouth }; const f = q.out === "throw", side = { x: -out.z, z: out.x }; q.b = f ? { x: b.x + out.x * 0.46 + side.x * 0.24, y: 2.02, z: b.z + out.z * 0.46 + side.z * 0.24 } : { x: b.x + out.x * 0.56, y: HOLD.high - 4.905 * DROP * DROP, z: b.z + out.z * 0.56 }; return; }
    /* he takes it on the side it comes from, so it never has to run through his own legs; and plays it from in front of him, not from beside his heel */
    const pace = len(a.vx, a.vz), way = pace > 1.5 ? { x: a.vx / pace, z: a.vz / pace } : towards(q.from, q.to), src = acts[k - 1], comes = src && src.who >= 0 ? towards(a, src.b) : way, turnTo = wrap(Math.atan2(way.x, way.z) - Math.atan2(comes.x, comes.z)), side0 = Math.atan2(comes.x, comes.z) + clamp(turnTo, -1.25, 1.25);
    const go = len(b.vx, b.vz), lead = firm.has(q) ? 0 : 0.85 * clamp((go - 0.8) / 2, 0, 1), px = out.x + (go > 0.1 ? (b.vx / go) * lead : 0), pz = out.z + (go > 0.1 ? (b.vz / go) * lead : 0), pl = len(px, pz) || 1;
    q.a = put(plus(a, { x: Math.sin(side0), z: Math.cos(side0) }, BOOT), R); q.b = put(plus(b, { x: px / pl, z: pz / pl }, BOOT), R); missed[k] = Math.max(gapOf(a, q.from), gapOf(b, q.to) * 0.6);
    const loosed = acts[k - 1]; if (loosed?.out === "loose") { const at = fly(loose(loosed.b, loosed.land!, loosed.angle!), q.recv - loosed.free); q.a = put(at, at.y); }
  });
  meet();
  /* the last step: whoever is a pace short of where the laws want him takes that pace, spread over a second and a half */
  const staged = { events, scenes, acts, off: P.off, lined: P.lined, look }; judge(staged);
  const pace = (i: number, t: number, dx: number, dz: number, fixed?: number) => {
    let before = 1.6 + Math.max(0, len(dx, dz) - 2) * 0.5, after = fixed ?? 1.5;
    /* nor may he run faster than anyone can on the way there: then he sets off sooner */
    for (; before < 5; before += 0.4) { let fast = 0; for (let j = Math.max(0, Math.ceil((t - before) * HZ)); j < Math.min(steps - 1, t * HZ); j++) { const u = j / HZ - t, v = (-0.5 * Math.PI * Math.sin((Math.PI * u) / before)) / before, k = j * 22 + i; fast = Math.max(fast, len((X[k + 22]! - X[k]!) * HZ + dx * v, (Z[k + 22]! - Z[k]!) * HZ + dz * v)); } if (fast <= LEGS.fastest) break; }
    // The pace is given back on the run: over a longer stretch when he would have to run faster than anyone can.
    if (fixed === undefined || fixed === 1.5) for (; after < 4.5; after += 0.5) { let fast = 0; for (let j = Math.ceil(t * HZ); j < Math.min(steps - 1, (t + after) * HZ); j++) { const u = j / HZ - t, v = (-0.5 * Math.PI * Math.sin((Math.PI * u) / after)) / after, k = j * 22 + i; fast = Math.max(fast, len((X[k + 22]! - X[k]!) * HZ + dx * v, (Z[k + 22]! - Z[k]!) * HZ + dz * v)); } if (fast <= LEGS.fastest) break; }
    for (let j = Math.max(0, Math.ceil((t - before) * HZ)); j <= Math.min(steps - 1, (t + after) * HZ); j++) { const u = j / HZ - t, w = 0.5 + 0.5 * Math.cos((Math.PI * u) / (u < 0 ? before : after)); X[j * 22 + i]! += dx * w; Z[j * 22 + i]! += dz * w; }
  };
  for (let turn = 0; turn < 3; turn++) { let moved = false; for (const b of inspect(staged)) {
    if (b.by > (b.law === "offside position" || b.law === "offside by a street" ? 5 : b.law === "flagged but not offside" ? 6.5 : b.law === "in the area at a goal kick" ? 4 : 1.9)) continue; const q = acts[b.act]!, side = b.who < 11 ? 0 : 1, m = look(b.t, b.who), dir = side ? -1 : 1;
    if (b.law === "flagged but not offside") { const o = scenes.find((s) => s.offside?.act === b.act)!.offside!, D = 1 - side, need = along(side, o.line) - along(side, o.x) + 0.3, own = along(side, q.b.x) >= along(side, o.line) - 0.05 ? need : need * 0.6 /* level with the ball only he can move */, to = along(side, o.x) + own - 0.3; pace(b.who, b.t, dir * own, 0, Math.min(1.5, Math.max(0.4, acts[b.act + 1]!.recv - b.t))); for (let i = D * 11 + 1; i < D * 11 + 11; i++) { const a = along(side, look(b.t, i).x); if (a > to && a < 103) pace(i, b.t, dir * (to - a), 0); } moved = true; }
    else if (b.law === "offside receiver" || b.law === "offside position") { const n = acts[b.act + 1]; pace(b.who, b.t, -dir * (b.by + 0.15), 0, n?.who === b.who ? Math.min(1.5, Math.max(0.5, n.recv - b.t)) : 1.5); moved = true; }
    else if (b.law === "offside by a street") { pace(b.who, b.t, -dir * (b.by - 1.1), 0, Math.min(1.5, Math.max(0.5, (acts[b.act + 1]?.recv ?? b.t + 1.5) - b.t))); moved = true; }
    else if (b.law === "nearer than ten yards") { const dx = m.x - q.b.x, dz = m.z - q.b.z, d = len(dx, dz) || 1; pace(b.who, b.t, (dx / d) * (b.by + 0.1), (dz / d) * (b.by + 0.1)); moved = true; }
    else if (b.law === "beyond halfway at a kick-off") { pace(b.who, b.t, -dir * (b.by + 0.2), 0); moved = true; } else if (b.law === "in the area at a goal kick") { pace(b.who, b.t, -dir * (b.by + 0.2), 0); moved = true; }
  }
  if (!moved) break; meet(); judge(staged); } // moving one man can put another in the wrong: looked at again
  scenes.forEach((s, k) => { if (s.foul) { const i = P.ends[k]!; missed[i] = Math.max(missed[i]!, Math.max(0, len(s.foul.hit.x - s.foul.by.x, s.foul.hit.z - s.foul.by.z) - 0.8) * 1.6); } }); // a tackle that does not arrive needs more time as well

  /* everyone who loses his feet: the man who is fouled, and whoever comes down from an overhead kick or a diving header */
  const downs: Down[] = [];
  scenes.forEach((s, k) => {
    if (s.foul) {
      const f = s.foul; f.hit = look(s.shot, f.victim); f.by = look(s.shot, f.offender);
      downs.push({ who: f.victim, at: s.shot, until: s.shot + LYING + 2.4, key: k * 2 + 1, foul: true, hit: f.hit, push: shove(f), leg: { x: f.by.x - f.beside.x * 0.75, z: f.by.z - f.beside.z * 0.75 } });
    }
  });
  scenes.forEach((s, k) => { if (s.how !== "flip" && s.how !== "dive") return; const q = acts[P.ends[k]!]!, hit = look(s.shot, s.star); downs.push({ who: s.star, at: s.shot + 0.02, until: s.shot + LYING + 2.4, key: k * 2 + 1, foul: false, hit, push: { x: 0, z: 0 }, leg: null, from: { how: s.how, ball: q.b, aim: Math.atan2(s.mouth.x - q.b.x, s.mouth.z - q.b.z) } }); });
  const resting: Bed[] = scenes.map((s, k) => { const v = saves.get(k); if (v) { if (v.kind !== "dive") return null; const m = poseAt(v.play, v.meets - v.at + v.play.lands + 0.25).spine2; return { who: v.who, x: m[0], z: m[2] }; } const d = downs.find((q) => q.key === k * 2 + 1 && q.foul); return d ? { who: d.who, ...bedOf(d.hit, d.push) } : null; });
  /* the referee's own checks decide whether everyone had time to get where the rules want him */
  judge(staged); for (const b of inspect(staged)) if (b.law !== "not at the ball yet") /* that one is what `missed` itself measures */ missed[b.act] = Math.max(missed[b.act]!, b.by * 3 + 1.9);
  /** The lines each side is drawn up in at a moment: men of the match, 0 to 21, back to front and left to right. */
  const rows = (t: number): number[][] => [0, 1].flatMap((side) => { const l = seated(side, t); return rowsOf(l.slots, l.shape).map((r) => r.map((i) => side * 11 + i)); });
  return { sets, /** How much his side looks for the man in this place. */ hub: (team: number, i: number, t: number) => sought(story.traits[P.swaps.findLast((w) => w.i === team * 11 + i && t >= w.at)?.on ?? P.names[team]![i]!] ?? CALM), rows, events, scenes, acts, checks, seats: P.seats, exact, firsts: P.firsts, ends: P.ends, moves: P.moves, duels: P.duels, pasts, names: P.names, swaps: P.swaps, kicks: P.kicks, lined: P.lined, off: P.off, downs, /** Every save as it is made, and every dive that comes too late. */ saves: [...saves.values()], /** Those it was walked with. */ used: beds, beds: resting, missed, read, look, spell, total, X, Z };
}

/** Where the last man but one stood, and where the runner was, at the instant the ball was played. This is what the pictures show. */
export type Staged = { scenes: Scene[]; acts: Act[]; off: Map<number, number>; /** When both sides line up for a kick-off. */ lined: { from: number; until: number; side: number }[]; look: (t: number, i: number) => Man3 };
function judge(W: Staged) {
  for (const s of W.scenes) if (s.offside) { const o = s.offside, men = Array.from({ length: 11 }, (_, i) => (1 - s.side) * 11 + i).filter((i) => !(W.off.get(i)! < o.pass)).map((i) => along(s.side, W.look(o.pass, i).x)).sort((a, b) => b - a); o.line = world(s.side, Math.max(52.5, men[1] ?? 0, along(s.side, W.acts[o.act]!.b.x)), 0).x; o.x = W.look(o.pass, o.who).x; }
}

/** A leg put out for a ball that goes past just out of reach: who, when it is nearest, and where. */
export type Stab = { who: number; t: number; x: number; y: number; z: number };
/** A ball that flies past a man close enough to make him move, though it is not his: when he can first react, when it is nearest and where it is then, and what he does about it. */
export type Brush = { who: number; from: number; t: number; x: number; y: number; z: number; kind: "duck" | "block" | "leap" | "let" };
/** Seconds before a man's body answers what his eyes have seen. */
const REFLEX = 0.17;
function brushesOf(W: ReturnType<typeof walk>, ballAt: (t: number) => P3): Brush[] {
  const out: Brush[] = [], m: Man3 = { x: 0, z: 0, vx: 0, vz: 0 };
  W.acts.forEach((q, k) => { const n = W.acts[k + 1]; if (!n || q.out === "none" || q.out === "lost") return; const s = q.out === "shot" ? W.scenes.find((s) => s.shot === q.free) : undefined, until = s?.arrives ?? n.recv; let up: (Brush & { d: number }) | undefined;
    for (let i = 0; i < 22; i++) {
      if (i % 11 === 0 || i === q.who || i === n.who || s?.set?.wall.has(i) || (s && s.rival === i && s.how === "head") || (W.off.get(i) ?? 1e9) < q.free || W.acts.some((a) => a.who === i && a.recv - 0.5 < until && a.free + 0.4 > q.free)) continue;
      let best = 1.25, hit: { t: number; b: P3 } | undefined; for (let t = q.free + 0.05; t < until - 0.03; t += 1 / 60) { const b = ballAt(t); if (b.y > 3.05) continue; W.read(t, i, m); const d = len(m.x - b.x, m.z - b.z); if (d < best) { best = d; hit = { t, b: { ...b } }; } }
      if (!hit || W.downs.some((d) => d.who === i && hit!.t > d.at - 0.5 && hit!.t < d.until + 0.3)) continue;
      const { t, b } = hit, c = ballAt(t + 0.03), pace = len(c.x - b.x, c.z - b.z) / 0.03, foe = q.who >= 0 && q.who < 11 !== i < 11, from = Math.max(q.free + REFLEX, t - 0.36), it = { who: i, from, t, x: b.x, y: b.y, z: b.z };
      if (b.y > 2.1) { if (foe && !s && t - from > 0.3 && best < 1.1 && (!up || best < up.d)) up = { ...it, kind: "leap", d: best }; }
      else if (b.y > 1.05) { if (pace > 7) out.push({ ...it, kind: "duck" }); }
      else if (s && foe) out.push({ ...it, kind: "block" }); else if (pace > 6 && best < 0.95 && !foe) out.push({ ...it, kind: "let" });
    }
    if (up) out.push(up); });
  return out.sort((a, b) => a.t - b.t);
}
function stabsOf(W: ReturnType<typeof walk>, ballAt: (t: number) => P3): Stab[] {
  const out: Stab[] = [], m: Man3 = { x: 0, z: 0, vx: 0, vz: 0 };
  W.acts.forEach((q, k) => { const n = W.acts[k + 1]; if (!n || q.who < 0 || (q.out !== "pass" && q.out !== "shot" && q.out !== "loose")) return; const until = q.out === "shot" ? W.scenes.find((s) => s.shot === q.free)?.arrives ?? n.recv : n.recv;
    for (let i = q.who < 11 ? 11 : 0, e = i + 11; i < e; i++) { if (i % 11 === 0 || i === n.who || (W.off.get(i) ?? 1e9) < q.free || W.acts.some((a) => a.who === i && a.recv - 0.8 < until && a.free + 0.5 > q.free)) continue; let best = 2.05, hit: Stab | null = null;
      for (let t = q.free + 0.14; t < until - 0.05; t += 1 / 30) { const b = ballAt(t); if (b.y > (q.out === "shot" ? 1.05 : 0.75)) continue; W.read(t, i, m); const d = len(m.x - b.x, m.z - b.z); if (d < best) { best = d; hit = { who: i, t, x: b.x, y: b.y, z: b.z }; } }
      if (hit && !W.downs.some((d) => d.who === i && hit!.t > d.at - 0.4 && hit!.t < d.until + 0.3)) out.push(hit); } });
  return out.sort((a, b) => a.t - b.t);
}

/** The ball is solid, so whoever stands where it flies past takes half a step aside in time: an even sway out and back over about two seconds. */
function sidestep(W: ReturnType<typeof walk>, ballAt: (t: number) => P3) {
  const { acts, scenes, X, Z } = W, CLEAR = 0.8, n = X.length / 22;
  for (let pass = 0; pass < 2; pass++) acts.forEach((q, k) => {
    const next = acts[k + 1]; if (!next || q.out === "none") return; const s = q.out === "shot" ? scenes.find((x) => x.shot === q.free) : undefined, until = s ? s.arrives : next.recv, near = Array.from({ length: 22 }, () => ({ d: CLEAR, t: 0, dx: 0, dz: 0, vx: 0, vz: 0 }));
    for (let t = q.free + 0.1; t < until - 0.06; t += 1 / 60) { const b = ballAt(t); if (b.y > 2.05) continue; const c = ballAt(t + 0.02), f = t * HZ, a = Math.floor(f), u = f - a, o = a * 22; for (let i = 0; i < 22; i++) { const x = X[o + i]! * (1 - u) + X[o + 22 + i]! * u - b.x, z = Z[o + i]! * (1 - u) + Z[o + 22 + i]! * u - b.z, d = len(x, z), m = near[i]!; if (d < m.d) Object.assign(m, { d, t, dx: x, dz: z, vx: c.x - b.x, vz: c.z - b.z }); } }
    near.forEach((m, i) => {
      if (!m.t || W.saves.some((v) => v.who === i && m.t > v.at - 1.2 && m.t < v.until + 1.2) || s?.set?.wall.has(i) || i === q.who || i === next.who || (s && i === (1 - s.side) * 11 && (s.saved || s.goal)) || scenes.some((x) => x.foul && (i === x.foul.victim || i === x.foul.offender) && Math.abs(x.shot - m.t) < 1.9)) return;
      const busy = Math.min(9, ...acts.filter((a) => a.who === i).map((a) => (m.t < a.recv ? a.recv - m.t : m.t > a.free ? m.t - a.free : 0))), wide = Math.min(1.15, busy - 0.05); if (wide < 0.45) return;
      const l = len(m.vx, m.vz) || 1, px = -m.vz / l, pz = m.vx / l, side = m.dx * px + m.dz * pz, go = (side >= 0 ? 1 : -1) * (CLEAR - Math.abs(side)), /* while the line is being judged he sways along it, never across it */ flat = scenes.some((x) => x.offside && Math.abs(x.offside.pass - m.t) < wide) ? 0 : 1;
      for (let j = Math.max(0, Math.ceil((m.t - wide) * HZ)); j <= Math.min(n - 1, (m.t + wide) * HZ); j++) { const w = 0.5 + 0.5 * Math.cos((Math.PI * (j / HZ - m.t)) / wide); X[j * 22 + i]! += px * go * w * flat; Z[j * 22 + i]! += pz * go * w; }
    });
  });
}

/** Bodies are solid. Wherever two men would still share the same grass, whoever is free to move is somewhere else by then: out and back in one even sway, a man on the ball never. Men in a wall, in a save, on the ground or in the foul itself are placed by their own rules. */
function solid(W: ReturnType<typeof walk>) {
  const { acts, scenes, downs, X, Z } = W, n = X.length / 22, on = Array.from({ length: 22 }, () => new Uint8Array(n)), mark = (i: number, a: number, b: number, v: number) => { for (let k = Math.max(0, Math.ceil(a * HZ)); k <= Math.min(n - 1, b * HZ); k++) on[i]![k] = Math.max(on[i]![k]!, v); };
  acts.forEach((q) => { if (q.who >= 0) mark(q.who, q.recv - 0.2, q.free + 0.15, 1); }); for (const v of W.saves) mark(v.who, v.at - 0.4, v.until + 0.4, 2);
  for (const d of downs) mark(d.who, d.at - 0.9, d.until + 0.2, 2);
  for (const s of scenes) if (s.foul) for (const i of [s.foul.victim, s.foul.offender]) mark(i, s.shot - 2.4, s.shot + 0.6, 2);
  for (const s of scenes) if (s.set) for (const i of s.set.wall) mark(i, s.set.kick - 9, s.set.kick + 0.9, 2);
  /* Going past a man takes a stride of room on that side: the one who is beaten is the one who gives it. */
  const duel = new Map<number, [number, number]>(); for (const [q, d] of W.pasts) if (d.foe >= 0) duel.set(Math.min(q.who, d.foe) * 22 + Math.max(q.who, d.foe), [(d.at - 0.75) * HZ, (d.at + 0.65) * HZ]);
  for (let pass = 0; pass < 4; pass++) { let moved = 0;
    for (let a = 0; a < 22; a++) for (let b = a + 1; b < 22; b++) { const past = duel.get(a * 22 + b), room = (k: number) => (past && k > past[0] && k < past[1] ? 0.8 : BODIES); for (let k = 0; k < n; k++) {
      const x = X[k * 22 + a]! - X[k * 22 + b]!; if (x > 0.8 || x < -0.8) continue; let g = len(x, Z[k * 22 + a]! - Z[k * 22 + b]!), short = room(k); if (g >= short) continue;
      let e = k, at = k; for (let q = k; q < n; q++) { const o = q * 22, d = len(X[o + a]! - X[o + b]!, Z[o + a]! - Z[o + b]!); const r = room(q); if (d >= r) break; e = q; if (r - d > short - g) { g = d; at = q; short = r; } }
      const o = at * 22, o0 = Math.max(0, at - 2) * 22, o1 = Math.min(n - 1, at + 2) * 22, dx = X[o + a]! - X[o + b]!, dz = Z[o + a]! - Z[o + b]!, wx = X[o1 + a]! - X[o0 + a]! - X[o1 + b]! + X[o0 + b]!, wz = Z[o1 + a]! - Z[o0 + a]! - Z[o1 + b]! + Z[o0 + b]!, w = len(wx, wz), full = short + 0.02, /* while a line is being judged they part along it, never across it */ line = scenes.some((s) => s.offside && s.offside.pass * HZ > k - 40 && s.offside.pass * HZ < e + 40), ux = line ? 0 : g > 0.06 ? dx / g : w > 1e-3 ? -wz / w : 0, uz = line ? (dz >= 0 ? 1 : -1) : g > 0.06 ? dz / g : w > 1e-3 ? wx / w : 1, need = line ? Math.max(0, Math.sqrt(Math.max(0, full * full - dx * dx)) - Math.abs(dz)) : full - g, ramp = Math.ceil((0.5 + need * 0.9) * HZ), from = k - ramp, to = e + ramp;
      let ba = 0, bb = 0; for (let q = Math.max(0, k - 4); q <= Math.min(n - 1, e + 4); q++) { ba = Math.max(ba, on[a]![q]!); bb = Math.max(bb, on[b]![q]!); }
      const sa = ba > bb ? 0 : bb > ba ? 1 : 0.5; if (!(ba === 2 && bb === 2)) { moved++;
        for (let q = Math.max(0, from); q <= Math.min(n - 1, to); q++) { const f = q < k ? 0.5 - 0.5 * Math.cos((Math.PI * (q - from)) / ramp) : q > e ? 0.5 - 0.5 * Math.cos((Math.PI * (to - q)) / ramp) : 1, r = q * 22; X[r + a]! += ux * need * sa * f; Z[r + a]! += uz * need * sa * f; X[r + b]! -= ux * need * (1 - sa) * f; Z[r + b]! -= uz * need * (1 - sa) * f; } }
      k = e + 1; } }
    if (!moved) break; }
}

/* ---------- the film: every position and turn of the ball, worked out by its physics ---------- */
/** One touch while a man has the ball at his feet: when, where the ball is then, and which way it goes from there. The first of a spell is the one that brings it under control. */
export type Tap = { who: number; t: number; x: number; y: number; z: number; dx: number; dz: number; first: boolean };
export type Net = Push & { at: number; until: number; peak: number };
function film(W: ReturnType<typeof walk>) {
  const { events, scenes, acts, read, look, spell, total, off } = W, n = Math.ceil(total / STEP) + 2, B = new Float32Array(n * 3), Q = new Float32Array(n * 4), deep = new Float32Array(n), nets: Net[] = [], jumps: number[] = [], taps: Tap[] = [];
  const turn = new Float64Array([0, 0, 0, 1]); let last = still(0, 0), cut = 0;
  const spin = (wx: number, wy: number, wz: number) => { const w = Math.hypot(wx, wy, wz), h = (w * STEP) / 2; if (h > 1e-6) { const s = Math.sin(h) / w, x = wx * s, y = wy * s, z = wz * s, c = Math.cos(h), [a, b, d, e] = turn as unknown as [number, number, number, number]; turn[0] = c * a + x * e + y * d - z * b; turn[1] = c * b + y * e + z * a - x * d; turn[2] = c * d + z * e + x * b - y * a; turn[3] = c * e - x * a - y * b - z * d; const l = Math.hypot(turn[0]!, turn[1]!, turn[2]!, turn[3]!); for (let i = 0; i < 4; i++) turn[i]! /= l; } };
  const keep = (i: number, x: number, y: number, z: number) => { if (i < 0 || i >= n) return; B[i * 3] = x; B[i * 3 + 1] = y; B[i * 3 + 2] = z; Q.set(turn, i * 4); };
  const at = (t: number) => Math.round(t / STEP), man: Man3 = { x: 0, z: 0, vx: 0, vz: 0 };
  acts.forEach((q, k) => {
    const next = acts[k + 1], i0 = at(q.recv), iN = next ? at(next.recv) : n, kept = q.by === "hands" && q.out === "none", i1 = kept ? iN : at(q.free), s = q.out === "shot" ? scenes.find((x) => x.shot === q.free) : undefined;
    if (q.by === "new") { jumps.push(q.recv); cut = i0; }
    /* how it will leave, so that a throw can already be on its way out of the hand */
    const T = (iN - i1) * STEP, to = next?.a ?? q.b; let go: Ball;
    if (s) go = shotFrom(q.b, s.mouth, s.arrives - q.free);
    else if (q.out === "loose") go = loose(q.b, q.land!, q.angle!); else if (q.out === "none") go = still(q.b.x, q.b.z); else if (next && ((next.by === "touch" && next.a.y > 0.2) || (q.by === "touch" && q.b.y > 0.2))) { const far = gapOf(q.b, to); go = direct(q.b, to, T, far > 12 ? 11 : 0, far > 12 ? (q.b.z > 0 === q.b.x > 0 ? 1 : -1) * 16 : 0); } else if (q.out === "throw") go = direct(q.b, { ...to, y: 0.32 }, T, 6); else if (q.out === "punt") go = pass(q.b, to, T, true); else go = pass(q.b, to, T, q.out === "high");
    /* while he has it */
    if (q.by === "feet") {
      const span = q.free - q.recv, quick = gapOf(q.from, q.to) / Math.max(0.1, span), even = Math.max(1, Math.round(span / clamp(0.4 + quick * 0.1, 0.42, 1.05))), when = q.past ? touchesOf(q) : Array.from({ length: even + 1 }, (_, j) => j / even), touches = when.length - 1, dir = towards(q.from, q.to), out = towards(q.b, { x: q.b.x + go.vx, z: q.b.z + go.vz }), marks: V2[] = Array.from({ length: touches + 1 }, (_, j) => { if (j === touches) return q.b; const p = look(q.recv + span * when[j]!, q.who), v = len(p.vx, p.vz), d = v > 1 ? { x: p.vx / v, z: p.vz / v } : dir; return j ? plus(p, d, BOOT + 0.14) /* as far ahead as a leg reaches */ : { x: q.a.x, z: q.a.z }; }), y0 = last.y; void out;
      marks.forEach((m, j) => { const u = marks[j + 1]; if (u) { const d = gapOf(m, u) > 0.04 ? towards(m, u) : dir; taps.push({ who: q.who, t: q.recv + span * when[j]!, x: m.x, y: j ? R : Math.max(R, y0), z: m.z, dx: d.x, dz: d.z, first: !j }); } });
      const slip = { x: last.x - marks[0]!.x, z: last.z - marks[0]!.z }; let px = last.x, pz = last.z;
      for (let i = i0; i <= i1; i++) { const t = (i - i0) * STEP, f = clamp(t / span, 0, 1 - 1e-9), j = Math.min(touches - 1, Math.max(0, when.findLastIndex((v) => v <= f))), len = span * (when[j + 1]! - when[j]!), u = clamp((f * span - span * when[j]!) / Math.max(1e-6, len), 0, 1), a = marks[j]!, b = marks[j + 1]!, slow = 0.5 * 2.2 * len * len * u * (1 - u), d = gapOf(a, b), w = d > 0.2 ? u + slow / d : u, fade = Math.exp(-t * 14), x = mixv(a.x, b.x, w) + slip.x * fade, z = mixv(a.z, b.z, w) + slip.z * fade; spin((z - pz) / STEP / R, 0, -(x - px) / STEP / R); px = x; pz = z; keep(i, x, Math.max(R, y0 - 4.905 * t * t), z); }
    } else if (q.by === "still") for (let i = i0; i <= i1; i++) { keep(i, last.x, last.y, last.z); }
    else if (q.by === "hands") { // into the chest, then back over the shoulder and out, or dropped onto the boot
      const f = towards(q.to, kept ? { x: 0, z: 0 } : next?.from ?? q.to), side = { x: -f.z, z: f.x }, thrown = q.out === "throw", save = W.saves.find((v) => scenes[v.scene]!.arrives === q.recv), away = thrown ? q.free - WINDUP : q.free - DROP, h = COCKED;
      for (let i = i0; i <= i1; i++) {
        const t = i * STEP; read(t, q.who, man); const c = ease((t - q.recv) / 0.42), chest = { x: man.x + f.x * HOLD.ahead, y: HOLD.high, z: man.z + f.z * HOLD.ahead }; let x = mixv(q.a.x, chest.x, c), y = mixv(q.a.y, chest.y, c), z = mixv(q.a.z, chest.z, c);
        if (save && t < save.until) { const b = poseAt(save.play, t - save.at).ball, u = ease((t - save.until + 0.36) / 0.36); x = mixv(b[0], chest.x, u); y = mixv(b[1], chest.y, u); z = mixv(b[2], chest.z, u); }
        if (thrown && t > away) { const u = ease((t - away) / (WINDUP - h)), bx = man.x - f.x * 0.34 + side.x * 0.3, bz = man.z - f.z * 0.34 + side.z * 0.3; x = mixv(x, bx, u); z = mixv(z, bz, u); y = mixv(y, 1.78, u) + Math.sin(Math.PI * u) * 0.06;
          if (t > q.free - h) { const w = (t - q.free + h) / h, w2 = w * w, w3 = w2 * w, A = 2 * w3 - 3 * w2 + 1, E = 3 * w2 - 2 * w3, D = (w3 - w2) * h, p0 = look(q.free - h, q.who); x = (p0.x - f.x * 0.34 + side.x * 0.3) * A + q.b.x * E + go.vx * D; z = (p0.z - f.z * 0.34 + side.z * 0.3) * A + q.b.z * E + go.vz * D; y = 1.78 * A + q.b.y * E + go.vy * D; } }
        else if (!thrown && !kept) { const u = ease((t - q.free + 0.9) / 0.5) * 0.23; x += f.x * u; z += f.z * u; if (t > away) { const w = (t - away) / DROP; y = HOLD.high - 4.905 * (t - away) ** 2; x = mixv(x, q.b.x, ease(w)); z = mixv(z, q.b.z, ease(w)); } }
        keep(i, x, y, z);
      }
    }
    /* then it is on its own */
    const b: Ball = { ...go }, push: Push = { goal: 0, panel: "back", x: 0, y: 0, z: 0, deep: 0 }; if (q.by === "still") { b.x = last.x; b.z = last.z; }
    for (let i = i1; i <= iN; i++) {
      keep(i, b.x, b.y, b.z); if (i === iN) break; push.deep = 0; tick(b, push); spin(b.wx, b.wy, b.wz);
      const e = nets.at(-1), d = Math.abs(push.deep); if (d > 0.004 && i + 1 < n) { deep[i + 1] = push.deep; if (e && (i + 1) * STEP - e.until < 0.12 && e.goal === push.goal && e.panel === push.panel) { e.until = (i + 1) * STEP; if (d > Math.abs(e.peak)) Object.assign(e, { x: push.x, y: push.y, z: push.z, peak: push.deep }); } else nets.push({ ...push, at: (i + 1) * STEP, until: (i + 1) * STEP, peak: push.deep }); }
    }
    last = b;
  });
  for (let i = 0; i < at(acts[0]!.recv); i++) keep(i, 0, R, 0); void cut;

  const ballAt = (time: number): P3 => { const f = clamp(time / STEP, 0, n - 2), i = Math.floor(f), jump = jumps.some((j) => { const k = at(j); return i < k && i + 1 >= k; }), u = jump ? 0 : f - i, o = i * 3; return { x: mixv(B[o]!, B[o + 3]!, u), y: mixv(B[o + 1]!, B[o + 4]!, u), z: mixv(B[o + 2]!, B[o + 5]!, u) }; };
  const way = new Float32Array(4), turnAt = (time: number) => { const f = clamp(time / STEP, 0, n - 2), i = Math.floor(f), u = f - i, o = i * 4; let d = 0; for (let c = 0; c < 4; c++) d += Q[o + c]! * Q[o + 4 + c]!; const g = d < 0 ? -u : u; let l = 0; for (let c = 0; c < 4; c++) { way[c] = Q[o + c]! * (1 - u) + Q[o + 4 + c]! * g; l += way[c]! ** 2; } l = Math.sqrt(l) || 1; for (let c = 0; c < 4; c++) way[c]! /= l; return way; };
  /** How far each net stands out at this moment: with the ball while it is in, then swinging back to rest. */
  const netAt = (time: number): (Net & { now: number }) | null => { const e = nets.findLast((x) => x.at <= time); if (!e || time - e.until > 2) return null; const t = time - e.until; return { ...e, now: t <= 0 ? mixv(deep[Math.floor(time / STEP)]!, deep[Math.min(n - 1, Math.floor(time / STEP) + 1)]!, (time / STEP) % 1) : -0.3 * e.peak * Math.exp(-3.2 * t) * Math.sin(8.5 * t) }; };

  const scoreAt = (minute: number): [number, number] => [events.filter((e) => e.type === "goal" && e.side === "home" && e.t <= minute).length, events.filter((e) => e.type === "goal" && e.side === "away" && e.t <= minute).length];
  /** The least the clock can show when each scene begins: what it had reached by the end of all scenes before it. */
  const least: number[] = []; scenes.forEach((_, i) => { const had = scenes[i - 1]; least.push(had ? Math.max(least[i - 1]!, had.ev.t + (had.end - had.shot) / 60) : 0); });
  /** The clock stands at nought until the ball is kicked, runs in real time around a chance, winds forward between them, and stops at half-time until the second kick-off. */
  const minuteAt = (time: number): number => {
    const k = scenes.findLastIndex((s) => time >= s.start), real = (s: Scene, x: number): number => { return Math.max(least[scenes.indexOf(s)]!, s.ev.t + (x - s.shot) / 60); }; const after = (from: number, until: number, a: number, b: number) => mixv(a, b, inOut((time - from) / Math.max(0.1, until - from))), second = W.kicks.find((q) => q.minute === 45), first = W.kicks[0]!;
    const turn = (a: number, from: number, until: number, b: number) => (time >= second!.at ? after(second!.at, until, 45, b) : after(from, Math.min(from + 3.5, second!.at - 1), a, 45));
    if (k < 0) { const s = scenes[0]!; if (time <= first.at) return 0; return clamp(second && second.at < s.start ? turn(0, first.at, s.start, real(s, s.start)) : after(first.at, s.start, 0, real(s, s.start)), 0, 90); }
    const s = scenes[k]!, m = scenes[k + 1]; if (time <= s.end) return clamp(real(s, time), 0, 90); if (!m) return clamp(mixv(real(s, s.end), 90, inOut((time - s.end) / (total - s.end - 0.4))), 0, 90); const a = real(s, s.end), b = real(m, m.start); if (second && second.at > s.end && second.at < m.start) return clamp(turn(Math.min(a, 45), s.end, m.start, b), 0, 90); const g = W.swaps.filter((w) => w.seen && w.from === s.end);
    if (g.length) { const last = g.at(-1)!.at, hold = clamp(Math.max(...g.map((w) => w.t)), a, b), go = Math.min(b, hold + (last - s.end) / 60), u = (time - s.end) / 2.2; return clamp(u < 1 ? mixv(a, hold, inOut(u)) : time < last ? mixv(hold, go, (time - s.end - 2.2) / (last - s.end - 2.2)) : mixv(go, b, inOut((time - last) / Math.max(0.1, m.start - last))), 0, 90); }
    return clamp(mixv(a, b, inOut((time - s.end) / (m.start - s.end))), 0, 90);
  };
  const timeAt = (minute: number): number => { let a = 0, b = total; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (minuteAt(m) < minute) a = m; else b = m; } return a; };
  const men: Man3[] = Array.from({ length: 22 }, () => ({ x: 0, z: 0, vx: 0, vz: 0 }));
  const gone: boolean[] = Array(22).fill(false);
  /** The match at one moment. The list of players is reused between calls. */
  const now = (time: number): Moment => {
    const t = clamp(time, 0, total), k = Math.max(0, scenes.findLastIndex((s) => t >= s.start)), s = scenes[k]!, gap = t < s.start || (!!scenes[k + 1] && t > s.end), minute = minuteAt(t), counted = gap ? minute : t >= s.arrives ? Math.max(minute, s.ev.t + 0.001) : Math.min(minute, s.ev.t - 0.001);
    for (let i = 0; i < 22; i++) read(t, i, men[i]!); const q = acts[spell(t + 0.2)]!, held = q.who < 0 || (q.out === "shot" && t > q.free + (s.goal ? AFTER_GOAL : 0.4)) || (q.out === "loose" && t > q.free) ? -1 : q.who;
    for (const [i, at] of off) gone[i] = t > at && men[i]!.z < -35.6;
    return { minute, gone, ball: ballAt(t), turn: turnAt(t), holder: held, scene: s, index: k, men, score: scoreAt(counted), ballSeen: true };
  };
  return { at: now, ballOnly: ballAt, netAt, taps, /** Moments at which a new ball comes into play. */ jumps, minuteAt, timeAt };
}
