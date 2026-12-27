/**
 * Height, stronger foot and this season's shirt number for every player.
 *
 *   bun scripts/data/physique.ts      writes data/physique.json
 *
 * Numbers: the 2026-27 season articles already fetched by fetch-squads.ts
 * (English Wikipedia, CC BY-SA 4.0). Height and foot: the Transfermarkt dataset
 * of July 2026 (CC0). Anything not found stays null; nothing is guessed.
 */
import { join, resolve } from "node:path";
import { readCsv } from "./lib/csv.ts";
import { plain, same } from "./lib/people.ts";
import { readTables } from "./lib/wikitable.ts";

const ROOT = resolve(import.meta.dir, "../.."),
  RAW = join(ROOT, "data/raw");
const clubs = (await Bun.file(join(ROOT, "data/clubs.json")).json()) as { slug: string; name: string }[];
const reports = (await Bun.file(join(ROOT, "data/forecast/v0/reports.json")).json()) as any[],
  fixtures = new Map(
    ((await Bun.file(join(ROOT, "data/forecast/v0/fixtures.json")).json()) as any[]).map((f) => [f.id, f]),
  );
const squads = new Map<string, Set<string>>(clubs.map((c) => [c.slug, new Set<string>()]));
for (const r of reports) {
  const f = fixtures.get(r.fixture_id);
  for (const s of ["home", "away"]) for (const p of r[s].players) squads.get(f[s])!.add(p.player);
}

const people = await readCsv(join(RAW, "transfermarkt/players.csv")),
  byName = new Map<string, typeof people>();
for (const p of people)
  if (Number(p.last_season) >= 2023)
    for (const k of new Set([plain(p.name!), plain(p.name!).split(" ").at(-1)!]))
      byName.set(k, [...(byName.get(k) ?? []), p]);

const out: {
  club: string;
  player: string;
  number: number | null;
  height_cm: number | null;
  foot: "left" | "right" | "both" | null;
  /** Exact position, such as Left-Back. */ place: string | null;
  /** Transfermarkt player id. */ tm: string | null;
}[] = [];
for (const c of clubs) {
  const { html } = (await Bun.file(join(RAW, `wikipedia-2627/${c.slug}.json`)).json()) as { html: string },
    votes: { name: string; no: number }[] = [];
  for (const { rows } of readTables(html)) {
    const text = rows.map((r) => r.map((x: any) => String(x?.text ?? x ?? "").trim())),
      head = text.findIndex(
        (r) => r.some((x) => /^(no\.?|#|number|squad no\.?|n)$/i.test(x)) && r.some((x) => /player|name/i.test(x)),
      );
    if (head < 0) continue;
    const no = text[head]!.findIndex((x) => /^(no\.?|#|number|squad no\.?|n)$/i.test(x)),
      who = text[head]!.findIndex((x) => /player|name/i.test(x));
    for (const r of text.slice(head + 1))
      if (/^\d{1,2}$/.test(r[no] ?? "") && r[who] && !/^\d/.test(r[who]!))
        votes.push({ name: r[who]!.replace(/\(.*?\)|\[.*?\]|[†‡*§]/g, "").trim(), no: Number(r[no]) });
  }
  const listed = [...new Set(votes.map((v) => v.name))];
  for (const player of squads.get(c.slug)!) {
    const n = same(player, listed, (x) => x),
      nos = votes.filter((v) => v.name === n).map((v) => v.no),
      number = nos.length
        ? nos.toSorted((a, b) => nos.filter((x) => x === b).length - nos.filter((x) => x === a).length)[0]!
        : null;
    const key = plain(player),
      pool = [...new Set([...(byName.get(key) ?? []), ...(byName.get(key.split(" ").at(-1)!) ?? [])])],
      here = pool.filter((p) => plain(p.current_club_name!).includes(plain(c.name).split(" ")[0]!));
    // Two people can share a name: take the one at this club, or the only one there is.
    const hit =
        same(player, here, (p) => p.name!) ??
        (pool.filter((p) => plain(p.name!) === key).length === 1
          ? pool.find((p) => plain(p.name!) === key)
          : undefined),
      cm = Number(hit?.height_in_cm);
    out.push({
      club: c.slug,
      player,
      number,
      height_cm: cm >= 155 && cm <= 210 ? cm : null,
      foot: (["left", "right", "both"] as const).find((x) => x === hit?.foot) ?? null,
      place: hit?.sub_position || null,
      tm: hit?.player_id ?? null,
    });
  }
}
await Bun.write(join(ROOT, "data/physique.json"), JSON.stringify(out));
const share = (k: "number" | "height_cm" | "foot", s?: string) => {
  const x = out.filter((p) => !s || p.club === s);
  return `${x.filter((p) => p[k] !== null).length}/${x.length}`;
};
console.log(
  `players ${out.length}: number ${share("number")}, height ${share("height_cm")}, foot ${share("foot")}; left-footed ${out.filter((p) => p.foot === "left").length}`,
);
console.log(clubs.map((c) => `${c.slug} ${share("number", c.slug)}`).join(", "));
for (const n of ["Erling Haaland", "Phil Foden", "Bukayo Saka", "Declan Rice", "Harvey Barnes"])
  console.log(JSON.stringify(out.find((p) => p.player === n)));
// Two players of one club with the same number means a table was misread.
for (const c of clubs) {
  const seen = new Map<number, string[]>();
  for (const p of out) if (p.club === c.slug && p.number) seen.set(p.number, [...(seen.get(p.number) ?? []), p.player]);
  for (const [n, w] of seen) if (w.length > 1) console.log(`shared number ${c.slug} ${n}: ${w.join(", ")}`);
}
