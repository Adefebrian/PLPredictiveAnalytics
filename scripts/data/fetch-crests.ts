/**
 * Builds data/clubs.json (the 44 real clubs of this season's Premier League and
 * Championship) and downloads their official crests into data/crests/.
 *
 * Crests are club trademarks. They are fetched locally to identify the clubs
 * and are never committed to the repository.
 *
 *   bun scripts/data/fetch-crests.ts
 */
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readCsv } from "./lib/csv.ts";

const ROOT = resolve(import.meta.dir, "../..");
const HOST = "https://crests.football-data.org";

/** football-data.org team ids, each one checked by eye against its crest. */
const CREST_ID: Record<string, number> = {
  Arsenal: 57,
  "Aston Villa": 58,
  "Birmingham City": 332,
  "Blackburn Rovers": 59,
  "Bolton Wanderers": 60,
  Bournemouth: 1044,
  Brentford: 402,
  "Brighton and Hove Albion": 397,
  "Bristol City": 387,
  Burnley: 328,
  "Cardiff City": 715,
  "Charlton Athletic": 348,
  Chelsea: 61,
  "Coventry City": 1076,
  "Crystal Palace": 354,
  "Derby County": 342,
  Everton: 62,
  Fulham: 63,
  "Hull City": 322,
  "Ipswich Town": 349,
  "Leeds United": 341,
  "Lincoln City": 1126,
  Liverpool: 64,
  "Manchester City": 65,
  "Manchester United": 66,
  Middlesbrough: 343,
  Millwall: 384,
  "Newcastle United": 67,
  "Norwich City": 68,
  "Nottingham Forest": 351,
  Portsmouth: 325,
  "Preston North End": 1081,
  "Queens Park Rangers": 69,
  "Sheffield United": 356,
  Southampton: 340,
  "Stoke City": 70,
  Sunderland: 71,
  "Swansea City": 72,
  "Tottenham Hotspur": 73,
  Watford: 346,
  "West Bromwich Albion": 74,
  "West Ham United": 563,
  "Wolverhampton Wanderers": 76,
  Wrexham: 404,
};

const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "-");

const rows = await readCsv(join(ROOT, "data/raw/nightly/clubs.csv"));
await mkdir(join(ROOT, "data/crests"), { recursive: true });

const clubs = await Promise.all(
  rows.map(async (r) => {
    const id = CREST_ID[r.club!];
    if (!id) throw new Error(`no crest id for ${r.club}`);
    for (const ext of ["svg", "png"]) {
      const res = await fetch(`${HOST}/${id}.${ext}`);
      if (!res.ok) continue;
      const file = `${slug(r.club!)}.${ext}`;
      await Bun.write(join(ROOT, "data/crests", file), await res.arrayBuffer());
      return {
        slug: slug(r.club!),
        name: r.club!,
        short_name: r.short_name!,
        code: r.abbr!,
        competition: r.competition!,
        ground: r.ground!,
        city: r.city!,
        capacity: Number(r.capacity) || null,
        crest: file,
      };
    }
    throw new Error(`no crest file for ${r.club}`);
  }),
);
clubs.sort((a, b) => a.competition.localeCompare(b.competition) || a.name.localeCompare(b.name));

await Bun.write(join(ROOT, "data/clubs.json"), `${JSON.stringify(clubs, null, 2)}\n`);
const per = Map.groupBy(clubs, (c) => c.competition);
console.log([...per].map(([k, v]) => `${k}: ${v.length} clubs`).join(", "));
