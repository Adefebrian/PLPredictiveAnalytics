/**
 * Checks data/moves.json: who stops or starts being available for a club.
 *
 *   bun scripts/data/check-moves.ts
 *
 * Exit code 1 when anything is wrong. Names that are not in the project's
 * player list are printed, and are an error only for the club a player leaves.
 */
import { resolve } from "node:path";
import { plain, same } from "./lib/people.ts";

type Move = {
  player: string;
  club: string | null;
  to: string;
  to_club: string | null;
  kind: string;
  status: string;
  last_day: string | null;
  first_day: string | null;
  already_absent_since: string | null;
  source: string;
  source_name: string;
  second_source: string | null;
  note: string;
};
type Called = {
  player: string;
  club: string;
  country: string;
  status: string;
  released_from: string | null;
  source: string;
};
type Tournament = { name: string; from: string; to: string; players: Called[] };
type Moves = {
  made: string;
  window: { opens: string; closes: string; source: string };
  moves: Move[];
  tournaments: Tournament[];
  notes: string[];
};

const ROOT = resolve(import.meta.dir, "../..");
const read = async (path: string) => JSON.parse(await Bun.file(resolve(ROOT, path)).text());

const KINDS = ["sold", "released", "loan out", "loan ends", "loan recalled", "contract ends", "retired"];
const STATUSES = ["confirmed", "agreed", "reported"];
const CALLED = ["named in final squad", "named in provisional squad", "expected"];
const MOVE_KEYS = [
  "player",
  "club",
  "to",
  "to_club",
  "kind",
  "status",
  "last_day",
  "first_day",
  "already_absent_since",
  "source",
  "source_name",
  "second_source",
  "note",
];
const FROM = "2026-08-01";
const TO = "2027-06-30";

const text = await Bun.file(resolve(ROOT, "data/moves.json")).text();
const data = JSON.parse(text) as Moves;
const slugs = new Set(((await read("data/clubs.json")) as { slug: string }[]).map((c) => c.slug));
const squads = Map.groupBy(
  (await read("data/forecast/published/players.json")) as { player: string; club: string }[],
  (p) => p.club,
);

const errors: string[] = [];
const unmatched: string[] = [];

const realDate = (d: unknown) => {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};
function date(at: string, field: string, d: string | null) {
  if (d === null) return;
  if (!realDate(d)) errors.push(`${at}: ${field} is not an ISO date: ${d}`);
  else if (d < FROM || d > TO) errors.push(`${at}: ${field} ${d} is outside ${FROM}..${TO}`);
}
function link(at: string, field: string, url: unknown) {
  if (typeof url !== "string" || !URL.canParse(url) || new URL(url).protocol !== "https:")
    errors.push(`${at}: ${field} is not an https address`);
}
/** Is he in that club's list, and spelled the way the list spells him? */
function inSquad(at: string, player: string, club: string, must: boolean) {
  const found = same(player, squads.get(club) ?? [], (p) => p.player);
  if (!found) {
    unmatched.push(`${player} (${club})`);
    if (must) errors.push(`${at}: not in the ${club} squad`);
  } else if (found.player !== player) errors.push(`${at}: the project spells him "${found.player}"`);
}

if (!realDate(data.made)) errors.push("made is not an ISO date");
date("window", "opens", data.window.opens);
date("window", "closes", data.window.closes);
if (data.window.opens >= data.window.closes) errors.push("window: opens is not before closes");
link("window", "source", data.window.source);
if (/[\u2013\u2014]|\p{Extended_Pictographic}/u.test(text)) errors.push("the file holds a long dash or an emoji");
if (!Array.isArray(data.notes) || data.notes.some((n) => typeof n !== "string" || !n.trim()))
  errors.push("notes must be a list of texts");

const seen = new Set<string>();
for (const [i, m] of data.moves.entries()) {
  const at = `moves[${i}] ${m.player}`;
  const keys = Object.keys(m);
  for (const k of MOVE_KEYS) if (!keys.includes(k)) errors.push(`${at}: ${k} is missing`);
  for (const k of keys) if (!MOVE_KEYS.includes(k)) errors.push(`${at}: unknown field ${k}`);
  for (const k of ["player", "to", "source_name", "note"] as const)
    if (typeof m[k] !== "string" || !m[k].trim()) errors.push(`${at}: ${k} is empty`);
  if (!KINDS.includes(m.kind)) errors.push(`${at}: unknown kind ${m.kind}`);
  if (!STATUSES.includes(m.status)) errors.push(`${at}: unknown status ${m.status}`);
  for (const k of ["club", "to_club"] as const)
    if (m[k] !== null && !slugs.has(m[k])) errors.push(`${at}: unknown ${k} ${m[k]}`);
  if (m.club !== null && m.club === m.to_club) errors.push(`${at}: leaves and joins the same club`);

  date(at, "last_day", m.last_day);
  date(at, "first_day", m.first_day);
  date(at, "already_absent_since", m.already_absent_since);
  if (m.first_day && !m.to_club) errors.push(`${at}: first_day without to_club`);
  if (m.last_day && m.first_day && m.first_day <= m.last_day) errors.push(`${at}: first_day is not after last_day`);
  if (m.already_absent_since && m.already_absent_since > data.made)
    errors.push(`${at}: already_absent_since is after ${data.made}`);

  link(at, "source", m.source);
  if (m.second_source !== null) link(at, "second_source", m.second_source);
  if (m.second_source === m.source) errors.push(`${at}: both sources are the same page`);

  if (m.club && slugs.has(m.club)) inSquad(at, m.player, m.club, true);
  if (m.to_club && slugs.has(m.to_club)) inSquad(at, m.player, m.to_club, false);

  const key = plain(m.player);
  if (seen.has(key)) errors.push(`${at}: the player has two rows`);
  seen.add(key);
}

for (const [i, t] of data.tournaments.entries()) {
  const name = `tournaments[${i}] ${t.name}`;
  date(name, "from", t.from);
  date(name, "to", t.to);
  if (t.from >= t.to) errors.push(`${name}: from is not before to`);
  const called = new Set<string>();
  for (const p of t.players) {
    const at = `${name}, ${p.player}`;
    if (!CALLED.includes(p.status)) errors.push(`${at}: unknown status ${p.status}`);
    if (!p.country?.trim()) errors.push(`${at}: country is empty`);
    date(at, "released_from", p.released_from);
    link(at, "source", p.source);
    if (!slugs.has(p.club)) errors.push(`${at}: unknown club ${p.club}`);
    else inSquad(at, p.player, p.club, true);
    const key = `${plain(p.player)}|${p.club}`;
    if (called.has(key)) errors.push(`${at}: listed twice`);
    called.add(key);
  }
}

function counts(title: string, values: string[]) {
  const n = [...Map.groupBy(values, (v) => v)]
    .map(([v, l]) => [v, l.length] as const)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  console.log(`${title}: ${n.map(([v, c]) => `${v} ${c}`).join(", ") || "none"}`);
}
console.log(
  `${data.moves.length} moves, ${data.tournaments.length} tournaments, ${data.tournaments.flatMap((t) => t.players).length} players called up`,
);
counts(
  "by kind",
  data.moves.map((m) => m.kind),
);
counts(
  "by status",
  data.moves.map((m) => m.status),
);
counts(
  "kind and status",
  data.moves.map((m) => `${m.kind}/${m.status}`),
);
counts(
  "leaving",
  data.moves.flatMap((m) => m.club ?? []),
);
counts(
  "arriving",
  data.moves.flatMap((m) => m.to_club ?? []),
);
console.log(
  `touch none of the 44 clubs: ${
    data.moves
      .filter((m) => !m.club && !m.to_club)
      .map((m) => m.player)
      .join(", ") || "none"
  }`,
);
console.log(`not in the project's player list: ${unmatched.join(", ") || "none"}`);
if (errors.length) {
  console.error(`\n${errors.length} errors\n${errors.join("\n")}`);
  process.exit(1);
}
console.log("no errors");
