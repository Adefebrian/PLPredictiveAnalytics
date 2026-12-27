/**
 * How each chance came about. The new model says so itself; for a timeline that
 * does not, the kind is drawn from what 361,836 real shots from the same part of
 * the pitch were (data/chance-kinds.json), always the same way for the same match.
 */
import type { Ev } from "./match.ts";
export type Table = {
  distance: number[];
  wide: number[];
  cells: Record<string, { origin: Record<string, number>; headed: Record<string, number> }>;
  technique: Record<string, number>;
};
const mulberry = (a: number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const draw = (of: Record<string, number>, u: number) => {
  let last = "";
  for (const [k, p] of Object.entries(of)) {
    last = k;
    if ((u -= p) < 0) return k;
  }
  return last;
};

export function fillKinds(events: Ev[], table: Table, seed: number): { events: Ev[]; drawn: number } {
  const rand = mulberry(seed),
    booked = new Set<string>();
  let drawn = 0;
  return {
    events: events.map((e): Ev => {
      if (e.type === "yellow") {
        booked.add(e.player);
        return e;
      }
      if (e.type === "red") return e.card ? e : { ...e, card: booked.has(e.player) ? "second yellow" : "straight red" };
      const a = rand(),
        b = rand(),
        c = rand();
      if ((e.type !== "shot" && e.type !== "goal") || e.x === undefined || e.y === undefined || e.origin) return e;
      const d = Math.hypot(105 - e.x, 34 - e.y),
        w = Math.abs(34 - e.y) / Math.max(1, 105 - e.x),
        cell = table.cells[`${table.distance.findIndex((v) => d < v) - 1}.${table.wide.findIndex((v) => w < v) - 1}`];
      if (!cell) return e;
      let origin = draw(cell.origin, a);
      if (origin === "direct free kick" && e.assist) origin = "open play"; // a free kick struck at goal has no assist
      const headed = b < (cell.headed[origin] ?? 0),
        technique = headed ? "normal" : origin === "direct free kick" ? "normal" : draw(table.technique, c);
      drawn++;
      return {
        ...e,
        origin,
        contact: headed ? "header" : undefined,
        technique: technique === "overhead kick" && d > 14 ? "normal" : technique,
      } as Ev;
    }),
    drawn,
  };
}
/** What to call a chance on screen, or nothing when it was an ordinary shot. */
export const nameKind = (e: Ev): string => {
  if (e.origin === "penalty") return "Penalty";
  if (e.origin === "direct free kick") return "Free kick";
  const how =
      e.technique === "overhead kick"
        ? "Overhead kick"
        : e.technique === "diving header"
          ? "Diving header"
          : e.contact === "header"
            ? "Header"
            : "",
    from = e.origin === "corner" ? "a corner" : e.origin === "free kick cross" ? "a free kick" : "";
  return how && from ? `${how} from ${from}` : how || (from ? `From ${from}` : "");
};
