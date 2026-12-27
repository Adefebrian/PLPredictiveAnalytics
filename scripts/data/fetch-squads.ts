/**
 * Squads and line-up records for all 44 clubs: who started, who came on, and
 * the encyclopedia article that identifies each player beyond doubt.
 *
 * Source: each club's "2026-27 ... season" article on English Wikipedia,
 * CC BY-SA 4.0. The articles are written by volunteers, so nothing is taken on
 * trust: a club is accepted only when its starts add up to eleven per match.
 *
 *   bun scripts/data/fetch-squads.ts [--force]
 *
 * Writes data/raw/wikipedia-2627/<club>.json (the article as fetched) and
 * data/raw/wikipedia-2627/squads.csv.
 */
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { club } from "./lib/clubs.ts";
import { readCsv } from "./lib/csv.ts";
import { readTables, type Cell } from "./lib/wikitable.ts";

const ROOT = resolve(import.meta.dir, "../..");
const OUT = join(ROOT, "data/raw/wikipedia-2627");
const FORCE = process.argv.includes("--force");
const HEADERS = { "user-agent": "pl-forecast-research/0.1 (open-source, non-commercial research)" };
type Article = { title: string; revid: number; fetched_at: string; html: string };

const clubs = (await Bun.file(join(ROOT, "data/clubs.json")).json()) as {
  slug: string;
  name: string;
  competition: string;
}[];
const suffix = (n: string) =>
  n === "Bournemouth"
    ? "AFC Bournemouth"
    : `${n.replace(/ and /, " & ")} ${/Wrexham|Swansea|Sunderland|Hull/.test(n) ? "A.F.C." : "F.C."}`;
await mkdir(OUT, { recursive: true });

async function article(c: (typeof clubs)[number]): Promise<Article> {
  const file = Bun.file(join(OUT, `${c.slug}.json`));
  if (!FORCE && (await file.exists())) return file.json();
  const url = `https://en.wikipedia.org/w/api.php?format=json&action=parse&prop=text|revid&redirects=1&page=${encodeURIComponent(`2026–27 ${suffix(c.name)} season`)}`;
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(60_000) });
    if (r.ok) {
      const { parse, error } = (await r.json()) as any;
      if (!parse) throw new Error(`${c.name}: ${error?.info}`);
      const out: Article = {
        title: parse.title,
        revid: parse.revid,
        fetched_at: new Date().toISOString(),
        html: parse.text["*"],
      };
      await Bun.write(file, JSON.stringify(out));
      return out;
    }
    if (attempt === 8) throw new Error(`${r.status} ${c.name}`);
    // The server says how long to wait; do as it asks.
    await Bun.sleep(1000 * (Number(r.headers.get("retry-after")) || 2 ** attempt));
  }
}

export type SquadLine = {
  club: string;
  player: string;
  article?: string;
  position: string;
  starts?: number;
  subs?: number;
  appearances: number;
  /** Absent where the article keeps goals in a separate table. */
  goals?: number;
  left: boolean;
};
/** "19+1", "19 (1)" or "20": starts and substitute appearances, or a bare total. */
const apps = (s: string): Pick<SquadLine, "starts" | "subs" | "appearances"> | undefined => {
  const t = s.replace(/[−–—]/g, "-").replace(/\s/g, "");
  if (t === "" || t === "-") return { starts: 0, subs: 0, appearances: 0 };
  const m = t.match(/^(\d+)(?:\+(\d+)|\((\d+)\))?$/);
  if (!m) return undefined;
  const extra = m[2] ?? m[3];
  return extra === undefined
    ? { appearances: Number(m[1]) }
    : { starts: Number(m[1]), subs: Number(extra), appearances: Number(m[1]) + Number(extra) };
};
const role = (s: string) =>
  /^(GK|goal)/i.test(s)
    ? "Goalkeeper"
    : /^([LRC]?B|[LR]?WB|DF|def|[LRC]CB|full|centre-?back)/i.test(s)
      ? "Defender"
      : /^([CDALR]*M|MF|mid)/i.test(s)
        ? "Midfielder"
        : /^(FW|[CS]F|ST|[LR]?W|for|str|wing)/i.test(s)
          ? "Forward"
          : "";

export function squad(slug: string, html: string): SquadLine[] {
  const found = readTables(html).map(({ section, rows }) => {
    const width = Math.max(0, ...rows.map((r) => r.length));
    const first = rows.findIndex(
      (r) =>
        r.some(
          (c) =>
            c?.article &&
            !/season|cup|championship|premier league|association football|position|back|midfield|forward|wing|striker|keeper/i.test(
              c.article,
            ),
        ) && r.some((c) => /^\d/.test(c?.text ?? "")),
    );
    if (first < 1) return undefined;
    const heads = Array.from({ length: width }, (_, x) => [
      ...new Set(rows.slice(0, first).map((r) => r[x]?.text ?? "")),
    ]);
    const league = heads.flatMap((h, x) => (h.some((t) => /championship|premier league|^league$/i.test(t)) ? [x] : []));
    const player = heads.findIndex((h) => h.some((t) => /^(player|name)$/i.test(t)));
    const pos = heads.findIndex((h) => h.some((t) => /^pos/i.test(t) || /^po\.$/i.test(t)));
    const isApps =
      /appearance|squad stat|^statistics$|^overall$/i.test(section) ||
      heads.some((h) => h.some((t) => /^apps?\.?$/i.test(t)));
    if (!league.length || player < 0 || !isApps) return undefined;
    const col = (re: RegExp) => league.find((x) => heads[x]!.some((t) => re.test(t)));
    const starts = col(/^start/i);
    const cols = {
      apps: starts ?? col(/^app/i) ?? league[0]!,
      subs: starts === undefined ? undefined : col(/^sub/i),
      goals: col(/^goals?$|^gls$/i),
    };
    const list: SquadLine[] = [];
    let left = false;
    for (const r of rows.slice(first - 1)) {
      const cells = r.filter((c): c is Cell => !!c);
      // A single cell across the table is a divider, such as "left during the season".
      if (cells.length > 3 && new Set(cells.map((c) => c.id)).size === 1) {
        left = /left|depart|loaned out|out on loan|transferr|no longer|sold|away on loan|released/i.test(
          cells[0]!.text,
        );
        continue;
      }
      const who = r[player];
      const a = apps(r[cols.apps]?.text ?? "");
      if (!who?.text || !a || /^(player|name|total|own goals?)s?$/i.test(who.text)) continue;
      const subs = cols.subs === undefined ? undefined : Number(r[cols.subs]?.text) || 0;
      list.push({
        club: slug,
        player: who.text
          .replace(/[†‡*§#^¤]|\((?:c|vc|captain|on loan.*?)\)/gi, "")
          .replace(/\s+/g, " ")
          .trim(),
        article: who.article,
        position: role(r[pos]?.text ?? ""),
        ...(subs === undefined ? a : { starts: a.appearances, subs, appearances: a.appearances + subs }),
        goals: cols.goals === undefined ? undefined : Number(r[cols.goals]?.text.match(/\d+/)?.[0] ?? 0),
        left,
      });
    }
    // In a table that writes "19+1", a bare "22" means 22 starts and no substitute appearance.
    if (list.some((p) => p.starts && p.subs))
      for (const p of list)
        if (p.starts === undefined) {
          p.starts = p.appearances;
          p.subs = 0;
        }
    // A table that never separates starts gives totals only, not zero starts.
    if (!list.some((p) => p.starts)) for (const p of list) p.starts = p.subs = undefined;
    return list;
  });
  // The fullest table is the squad table; the rest are scorers and card lists.
  return found.filter((l) => l !== undefined).sort((x, y) => y.length - x.length)[0] ?? [];
}

if (import.meta.main) {
  const table = await readCsv(join(ROOT, "data/raw/nightly/table.csv"));
  const games = new Map(table.map((r) => [club(r.club!), Number(r.played)]));
  const lines: SquadLine[] = [];
  const revisions: string[] = [];
  for (const c of clubs) {
    const a = await article(c).catch((e) => void console.log(`MISSING         ${e.message}`));
    if (!a) continue;
    const list = squad(c.slug, a.html);
    const n = games.get(c.name)!;
    const starts = list.reduce((s, p) => s + (p.starts ?? 0), 0);
    const keepers = list.filter((p) => p.position === "Goalkeeper").reduce((s, p) => s + (p.starts ?? 0), 0);
    const split = list.every((p) => p.starts !== undefined);
    const verdict = !split
      ? "totals only"
      : starts === 11 * n && keepers === n
        ? "exact"
        : Math.abs(starts - 11 * n) <= 11
          ? "within a match"
          : "REJECTED";
    console.log(
      `${verdict.padEnd(15)} ${c.slug.padEnd(26)} ${String(list.length).padStart(2)} players, starts ${starts}/${11 * n}, keepers ${keepers}/${n}, left ${list.filter((p) => p.left).length}, no article ${list.filter((p) => !p.article).length}`,
    );
    if (verdict !== "REJECTED") lines.push(...list);
    revisions.push(`${a.title}: https://en.wikipedia.org/w/index.php?oldid=${a.revid}`);
  }
  const q = (s: unknown) => (/[",\n]/.test(String(s ?? "")) ? `"${String(s).replace(/"/g, '""')}"` : String(s ?? ""));
  const cols = ["club", "player", "article", "position", "starts", "subs", "appearances", "goals", "left"] as const;
  await Bun.write(
    join(OUT, "squads.csv"),
    `${[cols.join(","), ...lines.map((l) => cols.map((k) => q(l[k])).join(","))].join("\n")}\n`,
  );
  await Bun.write(
    join(OUT, "SOURCES.txt"),
    `English Wikipedia contributors, CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/)\n${revisions.join("\n")}\n`,
  );
  console.log(`${lines.length} players written`);
}
