/**
 * Where on the pitch each player is expected to act.
 *
 *   bun scripts/data/player-maps.ts      writes data/player-maps.json
 *
 * Touches: how often, per 90 minutes, and where that exact position had the ball in the 380 Premier League
 * matches of 2015/16 (StatsBomb open events). Nobody publishes this season's
 * touches per player, so a player's touch map is his position's, and says so.
 * Shots: the player's own recorded shots (big five leagues, 2014 to 2022), mixed
 * with his position's pattern. The fewer shots he has, the more the pattern counts.
 *
 * A name is not proof of identity: a shot record is only used when the dates of
 * the shots fall on days Transfermarkt says that same player played (four days in
 * five, or half of them when the full name is identical).
 * `finish` is how often a shot from each cell went in, penalties aside.
 */
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { plain, same } from "./lib/people.ts";

const ROOT = resolve(import.meta.dir, "../.."),
  RAW = join(ROOT, "data/raw"),
  COLS = 21,
  ROWS = 14,
  PRIOR = 25;
type Body = { club: string; player: string; place: string | null; tm: string | null };
const bodies = (await Bun.file(join(ROOT, "data/physique.json")).json()) as Body[];
const squads = (await Bun.file(join(ROOT, "data/forecast/v0/reports.json")).json()) as any[],
  fixtures = new Map(
    ((await Bun.file(join(ROOT, "data/forecast/v0/fixtures.json")).json()) as any[]).map((f) => [f.id, f]),
  );
const role = new Map<string, string>();
for (const r of squads) {
  const f = fixtures.get(r.fixture_id);
  for (const s of ["home", "away"])
    for (const p of r[s].players) if (p.position) role.set(`${f[s]}|${p.player}`, p.position);
}
const fields = (l: string) => {
  const o: string[] = [];
  let v = "",
    q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i]!;
    if (q) {
      if (c === '"') {
        if (l[i + 1] === '"') {
          v += c;
          i++;
        } else q = false;
      } else v += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      o.push(v);
      v = "";
    } else v += c;
  }
  o.push(v);
  return o;
};

/* ---------- patterns per exact position ---------- */
const PLACES: Record<string, RegExp> = {
  Goalkeeper: /^Goalkeeper$/,
  "Centre-Back": /Center Back$/,
  "Left-Back": /^Left (Wing )?Back$/,
  "Right-Back": /^Right (Wing )?Back$/,
  "Defensive Midfield": /Defensive Midfield$/,
  "Central Midfield": /Center Midfield$/,
  "Attacking Midfield": /Attacking Midfield$|^Secondary Striker$/,
  "Left Winger": /^Left (Wing|Midfield)$/,
  "Right Winger": /^Right (Wing|Midfield)$/,
  "Centre-Forward": /Center Forward$|^Striker$/,
};
const ALIAS: Record<string, string> = {
    "Left Midfield": "Left Winger",
    "Right Midfield": "Right Winger",
    "Second Striker": "Attacking Midfield",
  },
  WIDE: Record<string, string[]> = {
    Goalkeeper: ["Goalkeeper"],
    Defender: ["Centre-Back", "Left-Back", "Right-Back"],
    Midfielder: ["Defensive Midfield", "Central Midfield", "Attacking Midfield"],
    Forward: ["Left Winger", "Right Winger", "Centre-Forward"],
  };
const TOUCH = new Set([
  "Pass",
  "Shot",
  "Dribble",
  "Clearance",
  "Interception",
  "Ball Recovery",
  "Duel",
  "Block",
  "Goal Keeper",
  "Miscontrol",
  "Ball Receipt*",
]);
const blank = () => new Float64Array(COLS * ROWS),
  pattern = Object.fromEntries(
    Object.keys(PLACES).map((k) => [k, { touch: blank(), shot: blank(), headed: blank(), minutes: 0 }]),
  );
const cell = (x: number, y: number) =>
  Math.min(ROWS - 1, Math.max(0, Math.floor(y * ROWS))) * COLS + Math.min(COLS - 1, Math.max(0, Math.floor(x * COLS)));
const known = new Map<string, string | undefined>();
/** One touch is one spell on the ball, as match statistics count it: taking a pass, carrying it and passing on is one, not three. Lost duels, passes that never arrived and goals let in are none. */
const isTouch = (e: any) =>
  TOUCH.has(e.type.name) &&
  !(
    e.ball_receipt?.outcome ||
    e.ball_recovery?.recovery_failure ||
    e.duel?.type?.name === "Aerial Lost" ||
    /^Lost/.test(e.duel?.outcome?.name ?? "") ||
    /^(Goal Conceded|Shot Faced|Penalty Conceded)$/.test(e.goalkeeper?.type?.name ?? "")
  );
let sides = 0,
  all = 0;
for (const m of (await Bun.file(join(RAW, "statsbomb/matches-27.json")).json()) as any[]) {
  const events = JSON.parse(
      gunzipSync(await Bun.file(join(RAW, `statsbomb/events/${m.match_id}.json.gz`)).bytes()).toString(),
    ) as any[],
    men = new Map<number, { on: number; off: number; at: Map<string, number> }>();
  let last = -1;
  sides += 2;
  for (const e of events) {
    if (e.type.name === "Starting XI")
      for (const q of e.tactics.lineup) men.set(q.player.id, { on: 0, off: 90, at: new Map() });
    if (e.type.name === "Substitution") {
      const t = Math.min(90, e.minute);
      const out = men.get(e.player.id);
      if (out) out.off = t;
      men.set(e.substitution.replacement.id, { on: t, off: 90, at: new Map() });
    }
    if (/Red|Second Yellow/.test(e.foul_committed?.card?.name ?? e.bad_behaviour?.card?.name ?? "")) {
      const out = men.get(e.player?.id);
      if (out) out.off = Math.min(90, e.minute);
    }
    const pos = e.position?.name;
    if (!pos || !e.location || !TOUCH.has(e.type.name)) continue;
    if (!known.has(pos))
      known.set(
        pos,
        Object.keys(PLACES).find((k) => PLACES[k]!.test(pos)),
      );
    const at = known.get(pos),
      c = cell(e.location[0] / 120, e.location[1] / 80);
    if (at && e.type.name === "Shot" && e.shot?.type?.name !== "Penalty") {
      pattern[at]!.shot[c]!++;
      if (e.shot.body_part?.name === "Head") pattern[at]!.headed[c]!++;
    }
    if (!isTouch(e)) continue;
    const again = e.player?.id === last;
    last = e.player?.id;
    if (again || !at) continue;
    pattern[at]!.touch[c]!++;
    all++;
    const man = men.get(last);
    if (man) man.at.set(at, (man.at.get(at) ?? 0) + 1);
  }
  for (const q of men.values()) {
    const n = [...q.at.values()].reduce((x, y) => x + y, 0);
    for (const [k, v] of q.at) pattern[k]!.minutes += ((q.off - q.on) * v) / n;
  }
}
console.log("touches per side and match", (all / sides).toFixed(0));
/** Blurs a grid a little and makes it sum to one. No cell is ever ruled out. */
const share = (g: Float64Array) => {
  const k = [0.06, 0.24, 0.4, 0.24, 0.06],
    a = blank(),
    b = blank();
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      k.forEach((w, i) => {
        a[r * COLS + Math.min(COLS - 1, Math.max(0, c + i - 2))]! += g[r * COLS + c]! * w;
      });
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      k.forEach((w, i) => {
        b[Math.min(ROWS - 1, Math.max(0, r + i - 2)) * COLS + c]! += a[r * COLS + c]! * w;
      });
  const t = b.reduce((x, y) => x + y, 0) + 0.02 * b.length;
  return b.map((x) => (x + 0.02) / t);
};
const merge = (keys: string[], k: "touch" | "shot") => {
  const g = blank();
  for (const x of keys)
    pattern[x]![k].forEach((v, i) => {
      g[i]! += v;
    });
  return g;
};

/* ---------- own shots, with proof that it is the same person ---------- */
const tm = new Map(bodies.filter((b) => b.tm).map((b) => [b.tm!, new Set<string>()]));
for (const l of (await Bun.file(join(RAW, "transfermarkt/appearances.csv")).text()).split("\n")) {
  const f = l.split('","');
  tm.get(f[2]!)?.add(f[5]!);
}
const text = (await Bun.file(join(RAW, "shots-1421/shots_dataset_cleaned.csv")).text()).split("\n"),
  H = fields(text[0]!),
  at = (n: string) => H.indexOf(n),
  I = {
    p: at("player"),
    id: at("player_id"),
    x: at("X"),
    y: at("Y"),
    d: at("date"),
    s: at("situation"),
    r: at("result"),
    b: at("shotType"),
  };
const seen = blank(),
  scored = blank();
const record = new Map<
  string,
  { name: string; shots: { x: number; y: number; day: string; goal: boolean; body: string }[] }
>();
for (const l of text.slice(1)) {
  if (!l) continue;
  const f = fields(l);
  if (f[I.s] === "Penalty") continue;
  const k = cell(+f[I.x]!, 1 - +f[I.y]!);
  seen[k]!++;
  scored[k]! += f[I.r] === "1" ? 1 : 0;
  let e = record.get(f[I.id]!);
  if (!e) record.set(f[I.id]!, (e = { name: f[I.p]!, shots: [] }));
  e.shots.push({ x: +f[I.x]!, y: 1 - +f[I.y]!, day: f[I.d]!.slice(0, 10), goal: f[I.r] === "1", body: f[I.b]! });
}
const byWord = new Map<string, { name: string; id: string }[]>();
for (const [id, e] of record)
  for (const w of new Set(plain(e.name).split(" "))) byWord.set(w, [...(byWord.get(w) ?? []), { name: e.name, id }]);

const round = (g: Float64Array) =>
  Array.from({ length: ROWS }, (_, r) => Array.from({ length: COLS }, (_, c) => +g[r * COLS + c]!.toPrecision(3)));
const players: Record<string, unknown>[] = [],
  mineOf: Record<string, unknown>[] = [];
let refused = 0;
for (const b of bodies) {
  const exact = b.place ? (ALIAS[b.place] ?? b.place) : null,
    keys = exact && PLACES[exact] ? [exact] : WIDE[role.get(`${b.club}|${b.player}`) ?? ""];
  if (!keys) continue;
  const prior = share(merge(keys, "shot"));
  let own: { x: number; y: number; day: string; goal: boolean; body: string }[] = [];
  if (b.tm) {
    const words = plain(b.player).split(" "),
      pool = [
        ...new Map(
          [...(byWord.get(words.at(-1)!) ?? []), ...(byWord.get(words[0]!) ?? [])].map((x) => [x.id, x]),
        ).values(),
      ],
      hit = same(b.player, pool, (x) => x.name),
      rec = hit && record.get(hit.id);
    if (rec) {
      const days = [...new Set(rec.shots.map((s) => s.day))],
        played = tm.get(b.tm)!,
        near = (d: string) =>
          [-1, 0, 1].some((k) => played.has(new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10)));
      if (days.filter(near).length / days.length >= (plain(hit!.name) === plain(b.player) ? 0.5 : 0.8)) own = rec.shots;
      else refused++;
    }
  }
  mineOf.push({
    club: b.club,
    player: b.player,
    places: keys,
    own: own.map((s) => [
      +(s.x * 105).toFixed(1),
      +(s.y * 68).toFixed(1),
      s.body === "RightFoot" ? "right" : s.body === "LeftFoot" ? "left" : "head",
    ]),
  });
  const g = blank();
  for (const s of own) g[cell(s.x, s.y)]!++;
  const mine = own.length ? share(g) : prior,
    w = own.length / (own.length + PRIOR);
  players.push({
    club: b.club,
    player: b.player,
    place: keys.length === 1 ? keys[0] : null,
    role: role.get(`${b.club}|${b.player}`) ?? null,
    shots: own.length,
    goals: own.filter((s) => s.goal).length,
    years: own.length
      ? [own[0]!.day, ...own.map((s) => s.day)]
          .toSorted()
          .filter((_, i, a) => i === 0 || i === a.length - 1)
          .map((d) => +d.slice(0, 4))
      : null,
    shot: own.length ? round(prior.map((p, i) => p * (1 - w) + mine[i]! * w)) : null,
  });
}
const places = Object.fromEntries(
  [
    ...Object.keys(PLACES).map((k) => [k, [k]] as const),
    ...Object.entries(WIDE).filter(([k]) => k !== "Goalkeeper"),
  ].map(([k, v]) => [
    k,
    {
      touch: round(share(merge(v, "touch"))),
      shot: round(share(merge(v, "shot"))),
      rate: +(
        merge(v, "touch").reduce((x, y) => x + y, 0) /
        (v.reduce((s, x) => s + pattern[x]!.minutes, 0) / 90)
      ).toFixed(1),
      touches: merge(v, "touch").reduce((x, y) => x + y, 0),
      shots: merge(v, "shot").reduce((x, y) => x + y, 0),
    },
  ]),
);
const base = scored.reduce((x, y) => x + y, 0) / seen.reduce((x, y) => x + y, 0),
  finish = seen.map((n, i) => (scored[i]! + base * 0.3 * 12) / (n + 12));
await Bun.write(
  join(ROOT, "data/player-maps.json"),
  JSON.stringify({ cols: COLS, rows: ROWS, places, finish: round(finish), players }),
);
/* what scripts/data/placement.ts starts from: each man's own shots with the foot he used, and the pattern of every position */
await Bun.write(
  join(ROOT, "data/processed/own-shots.json"),
  JSON.stringify({
    cols: COLS,
    rows: ROWS,
    patterns: Object.fromEntries(
      Object.entries(pattern).map(([k, v]) => [k, { shot: [...v.shot], headed: [...v.headed] }]),
    ),
    players: mineOf,
  }),
);
const withOwn = players.filter((p: any) => p.shots) as any[];
console.log(
  `players ${players.length}/${bodies.length}, exact position ${players.filter((p) => p.place).length}, own shot record ${withOwn.length} (${withOwn.reduce((s, p) => s + p.shots, 0)} shots), refused as another person ${refused}`,
);
console.log(
  "positions left out:",
  [...known]
    .filter(([, v]) => !v)
    .map(([k]) => k)
    .join(", ") || "none",
  "| touches",
  Object.entries(places)
    .map(([k, v]: any) => `${k} ${v.touches}/${v.shots}`)
    .join(", "),
);
const lane = (g: number[][]) =>
  ["left", "middle", "right"]
    .map(
      (n, i) =>
        `${n} ${(g.reduce((s, r, y) => s + (Math.floor((y / ROWS) * 3) === i ? r.reduce((a, b) => a + b, 0) : 0), 0) * 100).toFixed(0)}%`,
    )
    .join(" ");
console.log(
  "left-back touches",
  lane(places["Left-Back"]!.touch),
  "| right winger",
  lane(places["Right Winger"]!.touch),
);
for (const n of ["Mohamed Salah", "Erling Haaland", "Bukayo Saka", "Marcus Rashford", "Jacob Murphy", "Phil Foden"]) {
  const p = withOwn.find((x) => x.player === n);
  console.log(n, p ? `${p.shots} shots ${p.goals} goals ${p.years} ${lane(p.shot)}` : "no own record");
}
