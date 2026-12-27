/**
 * How often a shot from each part of the pitch comes from a corner, a free kick or
 * open play, and how often it is headed. Counted from 2014 to 2021 shots in
 * data/raw/shots-1421; the technique shares come from StatsBomb open data.
 * Writes data/chance-kinds.json. Only a stand-in for matches whose timeline does
 * not say how a chance came about.
 */
const text = await Bun.file("data/raw/shots-1421/shots_dataset_cleaned.csv").text();
const split = (l: string) => {
  const o: string[] = [];
  let s = "",
    q = false;
  for (const c of l) {
    if (c === '"') q = !q;
    else if (c === "," && !q) {
      o.push(s);
      s = "";
    } else s += c;
  }
  o.push(s);
  return o;
};
const lines = text.split("\n").filter(Boolean),
  head = split(lines[0]!),
  col = (n: string) => head.indexOf(n),
  seen = new Set<string>();
const I = { x: col("X"), y: col("Y"), s: col("situation"), k: col("shotType"), r: col("result"), id: col("id") };
export const DIST = [0, 6, 9, 12, 16.5, 20, 25, 30, 200],
  WIDE = [0, 0.35, 0.8, 9];
type Cell = Record<string, number>;
const cells: Record<string, { n: number; origin: Cell; headed: Cell }> = {};
let used = 0;
for (const l of lines.slice(1)) {
  const c = split(l),
    key = c[I.id]!;
  if (seen.has(key) || c[I.r] === "OwnGoal") continue;
  seen.add(key);
  const x = Number(c[I.x]) * 105,
    y = Number(c[I.y]) * 68,
    kind = c[I.s]!;
  if (!Number.isFinite(x) || kind === "Penalty") continue;
  const d = Math.hypot(105 - x, 34 - y),
    a = Math.abs(34 - y) / Math.max(1, 105 - x),
    i = DIST.findIndex((v) => d < v) - 1,
    j = WIDE.findIndex((v) => a < v) - 1,
    o = (
      {
        OpenPlay: "open play",
        FromCorner: "corner",
        SetPiece: "free kick cross",
        DirectFreekick: "direct free kick",
      } as Record<string, string>
    )[kind];
  if (!o) continue;
  const q = (cells[`${i}.${j}`] ??= { n: 0, origin: {}, headed: {} });
  q.n++;
  used++;
  q.origin[o] = (q.origin[o] ?? 0) + 1;
  if (c[I.k] === "Head") q.headed[o] = (q.headed[o] ?? 0) + 1;
}
const r = (v: number) => Math.round(v * 1e4) / 1e4;
const table = Object.fromEntries(
  Object.entries(cells).map(([k, q]) => [
    k,
    {
      n: q.n,
      origin: Object.fromEntries(Object.entries(q.origin).map(([o, n]) => [o, r(n / q.n)])),
      headed: Object.fromEntries(Object.entries(q.origin).map(([o, n]) => [o, r((q.headed[o] ?? 0) / n)])),
    },
  ]),
);
// Shots with the foot only, 418 Premier League matches in StatsBomb open data; headers are counted above.
const foot = { "half volley": 1412, volley: 709, "overhead kick": 69, lob: 75, backheel: 44, normal: 8479 },
  all = Object.values(foot).reduce((a, b) => a + b, 0);
await Bun.write(
  "data/chance-kinds.json",
  JSON.stringify({
    source: "Shots 2014 to 2021 (data/raw/shots-1421), technique from StatsBomb open data",
    shots: used,
    distance: DIST,
    wide: WIDE,
    cells: table,
    technique: Object.fromEntries(Object.entries(foot).map(([k, n]) => [k, r(n / all)])),
  }),
);
console.log(used, "shots");
for (const [k, q] of Object.entries(table).sort())
  console.log(k, q.n, JSON.stringify(q.origin), JSON.stringify(q.headed));
