/**
 * Formations: which there are, who stands where in them, and when they change.
 *
 * Places come from real tracking (data/shapes.json): for each role, with the ball and without it, where such a man
 * stood for every place of the ball. When a side changes its shape comes from 760 real line-ups (data/formations.json):
 * by minute, by score, and by whether it is a man short.
 */
import tracked from "../../../data/shapes.json";
import habits from "../../../data/formations.json";
type Fit = { x: number[]; y: number[] };
const ROLES = (tracked as any).roles as Record<string, [Fit, Fit]>, HAZARD = (habits as any).hazard as number[][][], NEXT = (habits as any).next as Record<string, Record<string, number>[][]>;
/** One place in a formation. `right` mirrors a role learned on the left. `line` is the line he belongs to, `front` how far forward it is, for seating players. */
export type Slot = { role: string; right: boolean; line: "K" | "D" | "M" | "F"; dx: number; dy: number; front: number; /** Where he stands on average, in his side's own measure: x 0 to 105 toward the other goal, y 0 on the left to 68. */ x: number; y: number };
/** From this minute on, this shape. */
export type Shape = { from: number; shape: string };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), dot = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; };

/** Where a man in this slot stands. `own` runs from 0 (the other side has the ball) to 1; the ball is at bx, by. */
export function stand(s: Slot, own: number, bx: number, by: number): { x: number; y: number } {
  const f = s.right ? -1 : 1, u = clamp((bx - 52.5) / 52.5, -0.95, 0.95), v = clamp((34 - by) / 34, -0.95, 0.95) * f, fx = [1, u, u * u, u * u * u, v * v, u * v * v], fy = [1, u, v, u * v, u * u, v * v * v, u * u * v], R = ROLES[s.role]!, w = own;
  const x = dot(R[0].x, fx) * (1 - w) + dot(R[1].x, fx) * w + s.dx, y = dot(R[0].y, fy) * (1 - w) + dot(R[1].y, fy) * w + s.dy * (0.6 + 0.4 * w);
  return { x: clamp(52.5 + x, 2.5, 101), y: clamp(34 - f * y, 1.8, 66.2) };
}
/** How far forward each kind of place is, for seating. */
const FRONT: Record<string, number> = { GK: 0, CB: 1, LCB: 1, LB: 2, LWB: 3, DM: 4, LDM: 4.2, LM: 5, AM: 6, LF: 7, LW: 7.5, CF: 9 };
const cache = new Map<string, Slot[]>();
/** The eleven places of a formation written the usual way, keeper first, then line by line from left to right. */
export function placesOf(name: string): Slot[] {
  const had = cache.get(name); if (had) return had;
  const n = name.split("-").map(Number), back = n[0]!, front = n.at(-1)!, mids = n.slice(1, -1), out: Slot[] = [], add = (role: string, right: boolean, line: Slot["line"], dx = 0, dy = 0) => out.push({ role, right, line, dx, dy, front: FRONT[role]! + dx * 0.05, x: 0, y: 0 });
  const pair = (role: string, line: Slot["line"], dx = 0, dy = 0) => { add(role, false, line, dx, dy); add(role, true, line, dx, dy); };
  add("GK", false, "K");
  if (back >= 5) pair("LWB", "D", -3); if (back === 4) pair("LB", "D"); if (back === 6) pair("LB", "D"); pair("LCB", "D", 0, back === 3 ? 2.5 : back === 4 ? 0 : 1.5); if (back % 2) add("CB", false, "D");
  mids.forEach((k, i) => {
    const last = i === mids.length - 1 && mids.length > 1, wings = back === 3 && i === 0 ? "LWB" : null; let c = k;
    if (last && mids.length > 1) { // the line behind the strikers
      if (c >= 3) { pair("LW", "F"); c -= 2; } if (c === 1) add("AM", false, "M"); else if (c === 2) pair(k === 2 ? "LF" : "LM", k === 2 ? "F" : "M", k === 2 ? -4 : 3, k === 2 ? -3 : 4); else if (c > 2) { pair("LM", "M", 3, 4); add("AM", false, "M"); } return; }
    if (c >= 4) { if (wings) pair(wings, "D"); else pair("LW", "M", -7, 3); c -= 2; }
    if (c === 1) add("DM", false, "M", 1); else if (c === 2) pair("LDM", "M", 0, 4); else if (c === 3) { pair("LM", "M", mids.length > 1 ? 0 : 1, 5); add("DM", false, "M", -1); } else if (c > 3) { pair("LDM", "M", -2, 4); pair("LM", "M", 2, 11); }
  });
  if (front === 1) add("CF", false, "F"); else if (front === 2) pair("CF", "F", -1, 6); else { pair("LW", "F", 0, 3); if (front === 3) add("CF", false, "F"); else pair("CF", "F", 0, 5); }
  for (const s of out) { const a = stand(s, 1, 52.5, 34), b = stand(s, 0, 52.5, 34); s.x = (a.x + b.x) / 2; s.y = (a.y + b.y) / 2; }
  const order = "KDMF", list = out.slice(0, 11).sort((a, b) => order.indexOf(a.line) - order.indexOf(b.line) || a.y - b.y); cache.set(name, list); return list;
}
export const known = (name: string) => /^\d(-\d){2,4}$/.test(name) && name.split("-").reduce((s, v) => s + Number(v), 0) === 10;

const rowsFor = new WeakMap<Slot[], number[][]>();
/** The lines of a formation, back to front, each from left to right: who is in which, by his number in the list of places. 4-2-3-1 gives four lines, 4-3-3 three. */
export function rowsOf(slots: Slot[], shape: string): number[][] {
  const had = rowsFor.get(slots); if (had) return had; const order = slots.map((s, i) => ({ s, i })).filter((q) => q.s && q.s.line !== "K").sort((a, b) => a.s.x - b.s.x), out: number[][] = []; let at = 0;
  for (const n of known(shape) ? shape.split("-").map(Number) : [4, 3, 3]) { out.push(order.slice(at, at + n).sort((a, b) => a.s.y - b.s.y).map((q) => q.i)); at += n; } rowsFor.set(slots, out); return out;
}

export type Seat = { player: string; position: string };
/** What decides who gets which place: height for the middle of the defence, the better foot for the side, goals and assists for how far forward. */
export type About = { height?: number | null; foot?: string | null; score?: number; assist?: number; /** The position he is listed at, such as Left-Back. */ place?: string | null };
/** Where a man of each listed position feels at home: metres up the pitch, and across from the left touchline. A centre half is at home on either side. */
const HOME: Record<string, [number, number]> = { Goalkeeper: [15, 34], "Centre-Back": [38, 34], "Left-Back": [45, 14], "Right-Back": [45, 54], "Defensive Midfield": [47, 34], "Central Midfield": [51, 34], "Attacking Midfield": [56, 34], "Left Winger": [57, 18], "Right Winger": [57, 50], "Centre-Forward": [62, 34], Defender: [41, 34], Midfielder: [51, 34], Forward: [59, 34] };
/** How far a place is from home, with the weaker foot counted against him. */
const misfit = (m: Seat, a: About, s: Slot) => {
  const known = !!a.place && !!HOME[a.place], h = HOME[known ? a.place! : m.position] ?? HOME.Midfielder!, wide = Math.abs(s.y - 34), dy = known ? Math.max(0, Math.abs(s.y - h[1]) - (h[1] === 34 ? 9 : 0)) : Math.max(0, wide - 12) * 0.5;
  const left = /left/i.test(a.foot ?? ""), right = /right/i.test(a.foot ?? ""), foot = (s.right && left) || (!s.right && right && wide > 1) ? (s.line === "D" ? 0.5 : 0.08) : 0, tall = s.line === "D" && !known ? (((a.height ?? 185) - 185) / 10) * (wide > 14 ? 0.3 : -0.3) : 0;
  return ((s.x - h[0]) / 7) ** 2 + (dy / 11) ** 2 + foot + tall + ((s.role === "GK") !== (m.position === "Goalkeeper") ? 1e3 : 0);
};
/** Puts eleven men into the places of a formation. The record names only four positions, so the exact place is a reasoned guess. */
export function seat<T extends Seat>(men: T[], shape: string, about: (name: string) => About): T[] {
  const places = placesOf(shape), lines = ["Goalkeeper", "Defender", "Midfielder", "Forward"], drive = (m: T) => { const a = about(m.player); return (a.score ?? 0) + 0.6 * (a.assist ?? 0); };
  const order = [...men].sort((a, b) => { const d = lines.indexOf(a.position) - lines.indexOf(b.position); return d || (a.position === "Defender" ? (about(b.player).height ?? 183) - (about(a.player).height ?? 183) : drive(a) - drive(b)); });
  const by = places.map((s, i) => ({ s, i })).sort((a, b) => a.s.front - b.s.front || a.s.y - b.s.y), out: T[] = []; by.forEach(({ i }, n) => { if (order[n]) out[i] = order[n]!; });
  const left = (i: number) => (/left/i.test(about(out[i]!.player).foot ?? "") ? 1 : /both/i.test(about(out[i]!.player).foot ?? "") ? 0.5 : 0);
  if (men.some((m) => about(m.player).place)) { // everyone as near to his own position as the eleven allows
    const know = out.map((m) => (m ? about(m.player) : {})), cost = (i: number, j: number) => misfit(out[i]!, know[i]!, places[j]!);
    for (let moved = true, n = 0; moved && n < 40; n++) { moved = false; for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (out[i] && out[j] && cost(i, j) + cost(j, i) < cost(i, i) + cost(j, j) - 1e-6) { [out[i], out[j]] = [out[j]!, out[i]!]; [know[i], know[j]] = [know[j]!, know[i]!]; moved = true; } }
    return out;
  }
  places.forEach((s, i) => { if (!s.right || !out[i]) return; const j = places.findIndex((q) => !q.right && q.role === s.role && q.dx === s.dx); if (j >= 0 && out[j] && left(i) > left(j)) [out[i], out[j]] = [out[j]!, out[i]!]; });
  return out;
}
/** Who takes which place when the shape changes: as little running as possible. `had[i]` and the answer say which place man i has. */
export function reseat(from: Slot[], to: Slot[], had: number[]): number[] {
  const cost = (i: number, k: number) => { const a = from[had[i]!]!, b = to[k]!; return Math.hypot((a.x - b.x) * 1.4, a.y - b.y); }, got = had.map((_, i) => i);
  for (let again = true; again; ) { again = false; for (let i = 1; i < 11; i++) for (let j = i + 1; j < 11; j++) if (cost(i, got[j]!) + cost(j, got[i]!) < cost(i, got[i]!) + cost(j, got[j]!) - 1e-6) { [got[i], got[j]] = [got[j]!, got[i]!]; again = true; } }
  return got;
}

const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list: Record<string, number>, r: number) => { const e = Object.entries(list), sum = e.reduce((s, [, p]) => s + p, 0); let x = r * sum; for (const [k, p] of e) if ((x -= p) <= 0) return k; return e.at(-1)?.[0]; };
export type Chance = { formation: string; p: number };
/** 0 behind, 1 level, 2 ahead. */
type State = (minute: number) => { score: 0 | 1 | 2; short: boolean };
/** One course of a match: the shape it starts in and every change, drawn from how real sides changed in that minute at that score. */
export function course(start: Chance[], state: State, seed: number, rand = mulberry(seed)): Shape[] {
  const list = start.filter((c) => known(c.formation)), first = pick(Object.fromEntries(list.map((c) => [c.formation, c.p])), rand()) ?? "4-3-3", out: Shape[] = [{ from: 0, shape: first }]; let now = first;
  for (let b = 0; b < 18; b++) { const at = state(b * 5 + 2.5); if (rand() > HAZARD[at.score]![at.short ? 1 : 0]![b]!) continue; const from = NEXT[now] ?? NEXT["4-2-3-1"]!, to = pick(from[at.short ? 1 : 0]![at.score]!, rand()); if (to && to !== now && known(to)) { now = to; out.push({ from: b * 5 + rand() * 5, shape: to }); } }
  return out;
}
/** The score as one side sees it, for a list of events. */
export const stateOf = (events: { t: number; type: string; side: string }[], side: "home" | "away"): State => (minute) => { let own = 0, other = 0, red = 0; for (const e of events) if (e.t <= minute) { if (e.type === "goal") e.side === side ? own++ : other++; else if (e.type === "red" && e.side === side) red++; } return { score: own < other ? 0 : own > other ? 2 : 1, short: red > 0 }; };

export type Outlook = { /** Chance of each shape at kick-off, at the hour and at the end, likeliest first. */ shapes: { shape: string; start: number; hour: number; end: number }[]; /** Chance that it changes shape at all, and by how the score stands at the hour. */ change: { any: number; behind: number; level: number; ahead: number }; /** Likeliest new shape after a change, by score. */ then: { behind: string; level: string; ahead: string } };
/** Plays the match many times, goals and reds by the forecast, and counts the shapes. */
export function outlook(start: Chance[], own: number[], other: number[], red: number, runs = 20000, seed = 7): Outlook {
  const rand = mulberry(seed), at = new Map<string, [number, number, number]>(), by = [[0, 0], [0, 0], [0, 0]], then: Record<string, number>[] = [{}, {}, {}]; let any = 0;
  for (let n = 0; n < runs; n++) {
    const a: number[] = [], b: number[] = []; let r = Infinity; for (let q = 0; q < 6; q++) { for (const [l, to] of [[own[q]!, a], [other[q]!, b]] as const) { let L = Math.exp(-l), k = 0, p = rand(); while (p > L && k < 9) { p *= rand(); k++; to.push(q * 15 + rand() * 15); } } if (rand() < red / 6) r = Math.min(r, q * 15 + rand() * 15); }
    const state: State = (m) => { const x = a.filter((t) => t <= m).length, y = b.filter((t) => t <= m).length; return { score: x < y ? 0 : x > y ? 2 : 1, short: r <= m }; }, c = course(start, state, 0, rand), when = (m: number) => c.findLast((s) => s.from <= m)!.shape, h = state(60).score;
    [when(0), when(60), when(90)].forEach((s, i) => { const e = at.get(s) ?? [0, 0, 0]; e[i]!++; at.set(s, e as [number, number, number]); }); if (c.length > 1) any++; by[h]![0]!++; if (c.length > 1) by[h]![1]!++; for (const s of c.slice(1)) { const w = state(s.from).score; then[w]![s.shape] = (then[w]![s.shape] ?? 0) + 1; }
  }
  const top = (r: Record<string, number>) => Object.entries(r).sort((x, y) => y[1] - x[1])[0]?.[0] ?? "", rate = (x: number[]) => (x[0] ? x[1]! / x[0] : 0);
  return { shapes: [...at].map(([shape, v]) => ({ shape, start: v[0] / runs, hour: v[1] / runs, end: v[2] / runs })).sort((x, y) => y.start - x.start || y.end - x.end), change: { any: any / runs, behind: rate(by[0]!), level: rate(by[1]!), ahead: rate(by[2]!) }, then: { behind: top(then[0]!), level: top(then[1]!), ahead: top(then[2]!) } };
}
