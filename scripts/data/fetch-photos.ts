/**
 * Real player photographs under free licences, from Wikimedia Commons.
 *
 * A photo is accepted only when the person is confirmed, not merely the name.
 * In order of strength: the club's own season article links to that person;
 * a Transfermarkt id whose birth date agrees; the exact name with the right
 * birth year or present club. When two routes name different pictures of
 * different people, neither is used. Everyone else keeps an honest gap.
 *
 *   bun scripts/data/fetch-photos.ts [club-slug ...]
 *
 * Writes data/photos.json (credits, safe to publish) and data/photos/ (images).
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Photo, PlayerForecast } from "../../contracts/forecast.ts";
import { club } from "./lib/clubs.ts";
import { readCsv, type Row } from "./lib/csv.ts";
import { plain, same } from "./lib/people.ts";

const ROOT = resolve(import.meta.dir, "../..");
const OUT = join(ROOT, "data/photos");
const HEADERS = { "user-agent": "pl-forecast-research/0.1 (open-source, non-commercial research)" };
const FREE = /^(cc0|cc[- ]by|public domain|pd|attribution|ogl|fal|gfdl|no restrictions|copyrighted free use)/i;

const clubKey = (label: string) =>
  plain(label.replace(/&/g, " and ").replace(/\b(A\.?F\.?C\.?|F\.?C\.?)(?=\s|$|\b)/g, " "))
    .replace(/\b(afc|fc|a f c|f c)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

async function get(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(url, {
      ...init,
      headers: { ...HEADERS, ...init.headers },
      signal: AbortSignal.timeout(60_000),
    });
    if (r.ok) return r;
    if (attempt === 5 || (r.status !== 429 && r.status < 500)) throw new Error(`${r.status} ${url.slice(0, 120)}`);
    await Bun.sleep(1000 * Math.max(Number(r.headers.get("retry-after")) || 0, 2 ** attempt));
  }
}
async function pool<T>(items: T[], size: number, work: (x: T) => Promise<void>) {
  const queue = items.slice();
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let x = queue.shift(); x !== undefined; x = queue.shift()) await work(x);
    }),
  );
}
const chunks = <T>(v: T[], n: number) =>
  Array.from({ length: Math.ceil(v.length / n) }, (_, i) => v.slice(i * n, i * n + n));

/* ---------- who needs a photo ---------- */
const squad = (await Bun.file(join(ROOT, "data/forecast/v0/players.json")).json()) as PlayerForecast[];
const [tm, fbref, articles] = await Promise.all([
  readCsv(join(ROOT, "data/raw/transfermarkt/players.csv")),
  readCsv(join(ROOT, "data/raw/fbref-2627/players_data_light-2026_2027.csv")),
  readCsv(join(ROOT, "data/raw/wikipedia-2627/squads.csv")),
]);
const squadOf = Map.groupBy(articles, (r) => r.club!);
const tmByName = Map.groupBy(tm, (r) => plain(r.name!));
const born = new Map<string, string>();
const slugOf = new Map(
  ((await Bun.file(join(ROOT, "data/clubs.json")).json()) as { slug: string; name: string }[]).map((c) => [
    c.name,
    c.slug,
  ]),
);
// Keyed by club as well: two players called Ben Davies play in these divisions.
for (const r of fbref)
  if (/Premier League/.test(r.Comp!)) born.set(`${slugOf.get(club(r.Squad!))}|${plain(r.Player!)}`, r.Born!);

type Person = { player: string; club: string; born?: string; tm?: Row; article?: string };
const people: Person[] = squad.map((p) => {
  const year = born.get(`${p.club}|${plain(p.player)}`);
  const at = p.club.replace(/-/g, " ");
  const found = (tmByName.get(plain(p.player)) ?? []).filter((r) => {
    const y = Number(r.date_of_birth?.slice(0, 4));
    return year ? String(y) === year : y >= 1984;
  });
  const here = found.filter((r) => clubKey(r.current_club_name!).includes(at));
  const tm = here.length === 1 ? here[0] : found.length === 1 ? found[0] : undefined;
  return {
    player: p.player,
    club: p.club,
    born: year,
    tm,
    article: same(p.player, squadOf.get(p.club) ?? [], (r) => r.player!)?.article || undefined,
  };
});

/* ---------- Wikidata: confirm the person, find the photo ---------- */
type Found = { file: string; by: NonNullable<Photo["matched_by"]>; person: string };
const found = new Map<Person, Found>();
const isHere = (labels: string[], club: string) =>
  labels.some((l) => !/women|w\.f\.c|under|u-?\d\d|reserve|academy/i.test(l) && clubKey(l) === club.replace(/-/g, " "));

const ask = async (query: string): Promise<any[]> => {
  const r = await get("https://query.wikidata.org/sparql?format=json", {
    method: "POST",
    body: new URLSearchParams({ query }),
    headers: { accept: "application/sparql-results+json" },
  });
  return ((await r.json()) as any).results.bindings;
};
const DETAILS = `OPTIONAL { ?p wdt:P569 ?dob } OPTIONAL { ?p wdt:P54 ?c. ?c rdfs:label ?cl. FILTER(LANG(?cl)="en") }`;
const PICKED = `(SAMPLE(?img) AS ?image) (SAMPLE(?dob) AS ?birth) (GROUP_CONCAT(DISTINCT ?cl; separator="|") AS ?clubs)`;
const file = (b: any) => decodeURIComponent(b.image.value.split("/").pop());
const clubsOf = (b: any): string[] => b.clubs?.value.split("|") ?? [];
const item = (b: any): string => b.p.value.split("/").pop();
const conflicts: string[] = [];

// Strongest route: the club's season article links the name to one person.
await pool(
  chunks(
    people.filter((p) => p.article),
    80,
  ),
  3,
  async (group) => {
    const rows = await ask(
      `SELECT ?t ?p ${PICKED} WHERE { VALUES ?t { ${group.map((p) => `${JSON.stringify(p.article)}@en`).join(" ")} } ?a schema:name ?t; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?p. ?p wdt:P106 wd:Q937857; wdt:P21 wd:Q6581097; wdt:P18 ?img. ${DETAILS} } GROUP BY ?t ?p`,
    );
    const byTitle = new Map(rows.map((b) => [b.t.value, b]));
    for (const p of group) {
      const b = byTitle.get(p.article!);
      if (!b) continue;
      const birth = b.birth?.value.slice(0, 4);
      if (!(Number(birth) >= 1984) || (p.born && Math.abs(Number(birth) - Number(p.born)) > 1)) {
        conflicts.push(
          `${p.player} (${p.club}): linked article is a person born ${birth}, expected ${p.born ?? "a current player"}`,
        );
        continue;
      }
      found.set(p, { file: file(b), by: "club article link", person: item(b) });
    }
  },
);
console.log(`matched by club article: ${found.size}`);

await pool(
  chunks(
    people.filter((p) => p.tm),
    200,
  ),
  3,
  async (group) => {
    const rows = new Map(
      (
        await ask(
          `SELECT ?tm ?p ${PICKED} WHERE { VALUES ?tm { ${group.map((p) => `"${p.tm!.player_id}"`).join(" ")} } ?p wdt:P2446 ?tm; wdt:P18 ?img. ${DETAILS} } GROUP BY ?tm ?p`,
        )
      ).map((b) => [b.tm.value, b]),
    );
    for (const p of group) {
      const b = rows.get(p.tm!.player_id!);
      if (!b) continue;
      const sameBirth = b.birth?.value.slice(0, 10) === p.tm!.date_of_birth?.slice(0, 10);
      // The id proves which person Wikidata means; this proves it is the player in our squad.
      const ours = p.born !== undefined || isHere([p.tm!.current_club_name!, ...clubsOf(b)], p.club);
      if (!sameBirth || !ours) continue;
      const already = found.get(p);
      if (!already) found.set(p, { file: file(b), by: "transfermarkt id", person: item(b) });
      else if (already.person !== item(b)) {
        conflicts.push(`${p.player} (${p.club}): article and id point to different people`);
        found.delete(p);
      }
    }
  },
);
console.log(`matched by article or id: ${found.size}`);

// Everyone else by exact name or alias, then confirmed by birth year or present club.
await pool(
  chunks(
    people.filter((p) => !found.has(p)),
    60,
  ),
  3,
  async (group) => {
    const names = group.map((p) => `${JSON.stringify(p.player)}@en`).join(" ");
    const rows = await ask(
      `SELECT ?name ?p ${PICKED} WHERE { VALUES ?name { ${names} } ?p rdfs:label|skos:altLabel ?name. ?p wdt:P106 wd:Q937857; wdt:P21 wd:Q6581097; wdt:P18 ?img. ${DETAILS} } GROUP BY ?name ?p`,
    );
    for (const p of group) {
      if (conflicts.some((c) => c.startsWith(`${p.player} (${p.club})`))) continue;
      const fits = rows.filter((b) => {
        const birth = b.birth?.value.slice(0, 4);
        return (
          b.name.value === p.player && Number(birth) >= 1984 && (p.born ? birth === p.born : isHere(clubsOf(b), p.club))
        );
      });
      // Two people who both fit is not a confirmation.
      if (fits.length === 1)
        found.set(p, {
          file: file(fits[0]),
          by: p.born ? "name and birth date" : "name and club",
          person: item(fits[0]),
        });
    }
  },
);
// One person appears twice only after moving club mid-season, and then each
// club's own article must link to them or the names must agree.
for (const [who, list] of Map.groupBy([...found], ([, f]) => f.person))
  if (
    list.length > 1 &&
    (new Set(list.map(([p]) => p.club)).size < list.length ||
      !list.every(([p, f]) => f.by === "club article link" || same(p.player, [list[0]![0]], (x) => x.player)))
  )
    for (const [p] of list) {
      conflicts.push(`${p.player} (${p.club}): shares ${who} with another player`);
      found.delete(p);
    }
console.log(`matched in total: ${found.size} of ${people.length}`);
if (conflicts.length) console.log(`refused ${conflicts.length} doubtful matches:\n  ${conflicts.join("\n  ")}`);

/* ---------- Commons: licence first, then the picture ---------- */
const info = new Map<string, any>();
await pool(chunks([...new Set([...found.values()].map((f) => f.file.replace(/_/g, " ")))], 40), 3, async (part) => {
  const url = `https://commons.wikimedia.org/w/api.php?format=json&origin=*&action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=500&iiextmetadatafilter=Artist|LicenseShortName|LicenseUrl&titles=${encodeURIComponent(part.map((f) => `File:${f}`).join("|"))}`;
  const { query } = (await (await get(url)).json()) as any;
  for (const page of Object.values(query.pages) as any[])
    if (page.imageinfo) info.set(page.title.slice(5), page.imageinfo[0]);
});
await mkdir(OUT, { recursive: true });
const text = (html = "") =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const photos = new Map<Person, Photo>();
const refused: string[] = [];
const save = () =>
  Bun.write(
    join(ROOT, "data/photos.json"),
    `${JSON.stringify(
      people.map((p) => photos.get(p) ?? { player: p.player, club: p.club }),
      null,
      1,
    )}\n`,
  );
// Regular starters first, so an interrupted run still covers who plays most.
const startsOf = (p: Person) => Number(same(p.player, squadOf.get(p.club) ?? [], (r) => r.player!)?.starts) || 0;
// Clubs named on the command line come before everyone else.
const first = new Set(process.argv.slice(2));
const order = [...found]
  .map(([p, f]) => ({ p, f, starts: startsOf(p) }))
  .sort((a, b) => Number(first.has(b.p.club)) - Number(first.has(a.p.club)) || b.starts - a.starts);
// The image server allows roughly thirty pictures a minute. One steady worker
// stays under that instead of running into the limit again and again.
const PACE_MS = 2_200;
await pool(order, 1, async ({ p, f }) => {
  const i = info.get(f.file.replace(/_/g, " "));
  const license = text(i?.extmetadata?.LicenseShortName?.value);
  if (!i?.thumburl || !FREE.test(license)) return void refused.push(`${p.player}: ${license || "no licence found"}`);
  const name = `${p.club}--${plain(p.player).replace(/ /g, "-")}--${f.person}.${/\.png(\?|$)/i.test(i.thumburl) ? "png" : "jpg"}`;
  const path = join(OUT, name);
  if (!existsSync(path)) {
    const r = await get(i.thumburl).catch(() => undefined);
    if (!r) return void refused.push(`${p.player}: the image server refused, run again later`);
    if (!r.headers.get("content-type")?.startsWith("image/")) return void refused.push(`${p.player}: not an image`);
    await Bun.write(path, await r.arrayBuffer());
    await Bun.sleep(PACE_MS);
  }
  photos.set(p, {
    player: p.player,
    club: p.club,
    file: `data/photos/${name}`,
    author: text(i.extmetadata.Artist?.value) || "Unknown author",
    license,
    license_url: i.extmetadata.LicenseUrl?.value,
    source_url: i.descriptionurl,
    matched_by: f.by,
  });
  if (photos.size % 50 === 0) {
    await save();
    console.log(`  ${photos.size} saved`);
  }
});
await save();

const premier = new Set(squad.filter((p) => p.competition === "Premier League").map((p) => `${p.club}|${p.player}`));
const count = (yes: boolean) => people.filter((p) => premier.has(`${p.club}|${p.player}`) === yes);
for (const [name, list] of [
  ["Premier League", count(true)],
  ["Championship", count(false)],
] as const)
  console.log(`${name}: ${list.filter((p) => photos.has(p)).length} of ${list.length} players have a licensed photo`);
if (refused.length) console.log(`refused ${refused.length}: ${refused.slice(0, 10).join("; ")}`);
