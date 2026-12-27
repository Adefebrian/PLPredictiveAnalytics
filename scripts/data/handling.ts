/**
 * How long, how far and which way real players of each position keep the ball before they pass it.
 * Source: SkillCorner open data (MIT), six matches with every spell on the ball: bun scripts/data/handling.ts
 *
 * Writes data/handling.json: for each position, real spells in order of length, thinned evenly to 48. Each is
 * [seconds, metres covered, metres from start to end, degrees off straight ahead, positive toward his own touchline].
 */
import { Glob } from "bun";
import { join } from "node:path";
const root = join(import.meta.dir, "../.."),
  dir = join(root, "data/raw/tracking/skillcorner"),
  KEEP = 48;
/** Right and left are the same job seen in a mirror. */
const ROLE: Record<string, [string, number]> = {
  GK: ["GK", 1],
  CB: ["CB", 1],
  LCB: ["LCB", 1],
  RCB: ["LCB", -1],
  LB: ["LB", 1],
  RB: ["LB", -1],
  LWB: ["LWB", 1],
  RWB: ["LWB", -1],
  DM: ["DM", 1],
  LDM: ["LDM", 1],
  RDM: ["LDM", -1],
  LM: ["LM", 1],
  RM: ["LM", -1],
  AM: ["AM", 1],
  LW: ["LW", 1],
  RW: ["LW", -1],
  LF: ["LF", 1],
  RF: ["LF", -1],
  CF: ["CF", 1],
};
function* rows(text: string) {
  let head: string[] | null = null,
    cell = "",
    row: string[] = [],
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += c;
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell.replace(/\r$/, ""));
      cell = "";
      if (!head) head = row;
      else yield Object.fromEntries(head.map((h, k) => [h, row[k] ?? ""])) as Record<string, string>;
      row = [];
    } else cell += c;
  }
}
const found: Record<string, number[][]> = {},
  once: Record<string, [number, number]> = {};
let matches = 0,
  spells = 0;
for await (const f of new Glob("*_dynamic_events.csv").scan(dir)) {
  matches++;
  for (const r of rows(await Bun.file(join(dir, f)).text())) {
    if (r.event_type !== "player_possession" || r.end_type !== "pass") continue;
    const role = ROLE[r.player_position!];
    if (!role) continue;
    const s = Number(r.duration),
      way = Number(r.distance_covered),
      dx = Number(r.x_end) - Number(r.x_start),
      dy = Number(r.y_end) - Number(r.y_start);
    if (![s, way, dx, dy].every(Number.isFinite) || s > 12) continue;
    /* coordinates run along the attack; a positive y is the attacker's left */
    const straight = Math.hypot(dx, dy);
    (found[role[0]] ??= []).push([
      s,
      Math.max(way, straight),
      straight,
      straight > 0.3 ? (Math.atan2(dy * role[1], dx) * 180) / Math.PI : 0,
    ]);
    const o = (once[role[0]] ??= [0, 0]);
    o[1]++;
    if (r.one_touch === "True") o[0]++;
    spells++;
  }
}
const at = (v: number[], q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))]!,
  roles = Object.fromEntries(
    Object.entries(found)
      .filter(([, l]) => l.length >= 40)
      .map(([k, l]) => {
        l.sort((a, b) => a[0]! - b[0]!);
        return [
          k,
          Array.from({ length: Math.min(KEEP, l.length) }, (_, i) =>
            l[Math.floor(((i + 0.5) / Math.min(KEEP, l.length)) * l.length)]!.map(
              (v, j) => +v.toFixed(j === 3 ? 0 : 2),
            ),
          ),
        ];
      }),
  );
await Bun.write(
  join(root, "data/handling.json"),
  JSON.stringify({
    basis: `${spells} spells on the ball that ended in a pass, ${matches} A-League matches of 2024/25, SkillCorner open data (MIT).`,
    roles,
  }),
);
for (const [k, l] of Object.entries(found)) {
  const t = l.map((x) => x[0]!),
    d = l.map((x) => x[2]!).sort((a, b) => a - b),
    f = l
      .filter((x) => x[2]! > 2)
      .map((x) => x[3]!)
      .sort((a, b) => a - b);
  console.log(
    k.padEnd(4),
    String(l.length).padStart(5),
    "one touch",
    ((once[k]![0] / once[k]![1]) * 100).toFixed(0) + "%",
    "seconds",
    [0.25, 0.5, 0.75, 0.9].map((q) => at(t, q)).join("/"),
    "metres",
    [0.25, 0.5, 0.75, 0.9].map((q) => at(d, q).toFixed(1)).join("/"),
    "degrees out",
    f.length ? [0.1, 0.5, 0.9].map((q) => at(f, q).toFixed(0)).join("/") : "",
  );
}
