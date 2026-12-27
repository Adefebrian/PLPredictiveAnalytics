// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/**
 * One live run: new results in, checked, forecasts judged, matches learned, new forecasts logged, folder switched.
 *
 *   bun scripts/live/run.ts                 fetch, and make a new forecast when there are new results
 *   bun scripts/live/run.ts --log-only      stop after the log (about a minute), no new folder
 *   bun scripts/live/run.ts --no-fetch      use what was fetched last
 *   bun scripts/live/run.ts --force         make a new forecast without new results
 *   options: --base v3.2  --seasons 200000  --threads 5  --no-squads (leave the 44 squad articles as they are)
 *
 * Started by hand, or by .github/workflows/live.yml after the matches of a slot (cloud.ts). It can be run again at any time: without new results it changes nothing.
 * Forecasts go to data/forecast/live, new results to data/processed/live. The base is never written, and the run
 * proves that at its end. Design: docs/design/live-mode.md, sizes: docs/model/live.md.
 */
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { cp, mkdir, readdir, rename, rm, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Award, Bracket, FixtureForecast, SeasonForecast } from "../../contracts/forecast.ts";
import type { LiveRecord, LiveState } from "../../contracts/live.ts";
import { club } from "../data/lib/clubs.ts";
import type { Row } from "../data/lib/csv.ts";
import {
  type Held,
  type Scores,
  type Tables,
  ahead,
  credit,
  fromCsv,
  hold,
  league,
  level,
  namesakes,
  odd,
  pinned,
  pinnedMatches,
  sameMan,
  toCsv,
  unlike,
} from "./prepare.ts";
import { type Folder, shifts } from "./shifts.ts";

export const ROOT = resolve(import.meta.dir, "../..");
export const LIVE = join(ROOT, "data/forecast/live");
export const WORK = join(ROOT, "data/processed/live");
/** A project folder of its own with the new results; everything else in it is a link to the frozen files. */
export const SHADOW = join(WORK, "root");
const RAW = join(SHADOW, "data/raw");
export const arg = (name: string, or: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : or;
};
export const has = (name: string) => process.argv.includes(`--${name}`);
export const BASE = arg("base", "v3.2");
const LIST = join(ROOT, `data/processed/goal-model-${BASE}.sha256`);
/** The files of 2026/27 the base was made from. A run lays new ones over copies of them, so they have to be the base's own. Written by `--seal-data`, once per base. */
const DATA = join(ROOT, `data/processed/base-data-${BASE}.sha256`),
  SEASON = ["nightly", "season-2627", "fbref-2627", "wikipedia-2627"];
export async function dataHashes(): Promise<string> {
  const files = SEASON.flatMap((d) =>
    readdirSync(join(ROOT, "data/raw", d))
      .filter((f) => !f.startsWith("."))
      .map((f) => `data/raw/${d}/${f}`),
  );
  for (const l of Object.values(LEAGUES)) files.push(`data/raw/openfootball/2026-27.${l}.json`);
  return `${(await Promise.all(files.sort().map(async (f) => `${await sha(join(ROOT, f))}  ${f}`))).join("\n")}\n`;
}
const KEEP = 5;
const UA = "Mozilla/5.0 (compatible; pl-forecast-research)";
export const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
export const say = (s: string) => console.log(`${new Date().toTimeString().slice(0, 8)} ${s}`);
export const stop = (s: string): never => {
  throw new Error(s);
};
export const sha = async (path: string) =>
  new Bun.CryptoHasher("sha256").update(await Bun.file(path).arrayBuffer()).digest("hex");
export const json = async <T>(path: string) => (await Bun.file(path).json()) as T;

/* ---------- nothing of the base may change ---------- */

/** Every file a live run must leave alone: forecasts, ledgers, hash lists, engine and the data they came from. */
export async function untouchable(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const walk = async (dir: string, deep: (path: string) => boolean): Promise<void> => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isSymbolicLink()) out.set(p, `link ${readlinkSync(p)}`);
      else if (e.isDirectory()) await walk(p, deep);
      // The large old sources by size and time, everything else by its content.
      else {
        const s = statSync(p);
        out.set(p, deep(p) ? await sha(p) : `${s.size} ${s.mtimeMs}`);
      }
    }
  };
  for (const v of readdirSync(join(ROOT, "data/forecast")))
    if (v !== "live" && !v.endsWith(".partial") && statSync(join(ROOT, "data/forecast", v)).isDirectory())
      await walk(join(ROOT, "data/forecast", v), () => true);
  out.set("published", readlinkSync(join(ROOT, "data/forecast/published")));
  await walk(join(ROOT, "data/ledger"), () => true);
  await walk(join(ROOT, "data/raw"), (p) => /nightly|2627|2026-27/.test(p));
  for (const f of readdirSync(join(ROOT, "data/processed")))
    if (/^goal-model|\.csv$/.test(f)) out.set(f, await sha(join(ROOT, "data/processed", f)));
  return out;
}
export const changed = (a: Map<string, string>, b: Map<string, string>) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));

/* ---------- the folder with the new results ---------- */

export async function link(from: string, to: string) {
  await rm(to, { recursive: true, force: true });
  await symlink(from, to);
}

async function shadow() {
  for (const d of ["data/raw", "data/forecast", "data/processed", "scripts"])
    await mkdir(join(SHADOW, d), { recursive: true });
  const own = ["nightly", "season-2627", "fbref-2627", "openfootball", "wikipedia-2627", "manifest.json"];
  for (const f of await readdir(join(ROOT, "data/raw")))
    if (!own.includes(f)) await link(join(ROOT, "data/raw", f), join(RAW, f));
  for (const f of ["clubs.json", "moves.json"]) await link(join(ROOT, "data", f), join(SHADOW, "data", f));
  for (const f of await readdir(join(ROOT, "data/processed")))
    if (!f.startsWith(".") && statSync(join(ROOT, "data/processed", f)).isFile())
      await link(join(ROOT, "data/processed", f), join(SHADOW, "data/processed", f));
  // What a run that was stopped or refused left behind.
  for (const f of await readdir(join(SHADOW, "data/processed")))
    if (f.startsWith("next-")) await rm(join(SHADOW, "data/processed", f), { recursive: true });
  for (const f of existsSync(LIVE) ? await readdir(LIVE) : [])
    if (f.startsWith(".next-")) await rm(join(LIVE, f), { recursive: true });
  await mkdir(LIVE, { recursive: true });
  await link(LIVE, join(SHADOW, "data/forecast/live"));
  await link(join(ROOT, "data/forecast/v0"), join(SHADOW, "data/forecast/v0"));
  // Copies, because each script writes into the project folder it lies in.
  await rm(join(SHADOW, "scripts"), { recursive: true, force: true });
  await cp(join(ROOT, "scripts/data"), join(SHADOW, "scripts/data"), { recursive: true });
  if (!existsSync(join(RAW, "manifest.json"))) await Bun.write(join(RAW, "manifest.json"), "{}");
  const of = join(RAW, "openfootball");
  await mkdir(of, { recursive: true });
  for (const f of await readdir(join(ROOT, "data/raw/openfootball")))
    if (!f.startsWith("2026-27") && !existsSync(join(of, f)))
      await symlink(join(ROOT, "data/raw/openfootball", f), join(of, f));
}

export async function run(
  cmd: string[],
  cwd: string,
  env: Record<string, string> = {},
  line?: (l: string) => Promise<void> | void,
): Promise<{ code: number; text: string }> {
  const p = Bun.spawn(cmd, { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  let text = "";
  const read = async (s: ReadableStream<Uint8Array>, each?: typeof line) => {
    const d = new TextDecoder();
    let rest = "";
    for await (const c of s) {
      const lines = (rest + d.decode(c, { stream: true })).split("\n");
      rest = lines.pop()!;
      for (const l of lines) {
        text += `${l}\n`;
        await each?.(l);
      }
    }
    text += rest;
  };
  await Promise.all([read(p.stdout, line), read(p.stderr)]);
  return { code: await p.exited, text };
}

/** The files as they came. Each run lays fresh copies of them into the shadow folder and changes only those. */
const CAME = join(WORK, "fetched");
/** Tables of the main source that change with a match. Its other files are the base's. */
const TABLES = [
  "matches",
  "goals",
  "cards",
  "match-xg",
  "player-match-xg",
  "squads",
  "table",
  "manager-spells",
] as const;
const OPEN = "https://matchdaynightly.com/api/open?part=";
const LEAGUES = { "Premier League": "en.1", Championship: "en.2" } as const;

/** New copies of the sources that change in a season. A source that is down keeps its last copy, and that is said. */
async function fetchNew(): Promise<string[]> {
  const down: string[] = [];
  await mkdir(CAME, { recursive: true });
  const swap = async (from: string, id: string) => {
    await rm(join(CAME, id), { recursive: true, force: true });
    await rename(from, join(CAME, id));
  };
  // The publisher's own open address (CC BY 4.0, allowed in its robots.txt): the tables of the archive the base was made
  // from, hours old instead of days. All eight or none, so one table never runs ahead of another.
  try {
    const next = join(CAME, "nightly.next");
    await rm(next, { recursive: true, force: true });
    let as = "";
    for (const f of TABLES) {
      const r = await fetch(OPEN + f, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(120_000) });
      if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
      const j = (await r.json()) as {
        license: string;
        data: Record<string, unknown>[];
        point_in_time: { data_as_of_utc: string };
      };
      if (!/^CC BY 4\.0/.test(j.license)) throw new Error(`${f}: the licence is now "${j.license}"`);
      const head = (await Bun.file(join(ROOT, "data/raw/nightly", `${f}.csv`)).text()).split(/\r?\n/, 1)[0]!.split(",");
      const lost = head.filter((h) => !(h in (j.data[0] ?? {})));
      if (lost.length) throw new Error(`${f}: no column ${lost.join(", ")}`);
      await Bun.write(
        join(next, `${f}.csv`),
        toCsv(
          j.data.map((r) =>
            Object.fromEntries(head.map((h) => [h, r[h] === null || r[h] === undefined ? "" : String(r[h])])),
          ),
        ),
      );
      as ||= j.point_in_time.data_as_of_utc;
      await Bun.sleep(3000);
    }
    await swap(next, "nightly");
    say(`results as of ${as}`);
  } catch (e) {
    down.push(`Matchday Nightly (${(e as Error).message})`);
  }
  for (const id of ["season-2627", "fbref-2627"]) {
    await rm(join(RAW, id), { recursive: true, force: true });
    const r = await run(["bun", "scripts/data/fetch-sources.ts", "--force", id], SHADOW);
    say(r.text.trim().split("\n").at(-1) ?? "");
    if (r.code === 0) await swap(join(RAW, id), id);
    else down.push(id);
  }
  for (const league of Object.values(LEAGUES)) {
    try {
      const r = await fetch(
        `https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/${league}.json`,
        { headers: { "user-agent": UA }, signal: AbortSignal.timeout(60_000) },
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      JSON.parse(text);
      await Bun.write(join(CAME, "openfootball", `2026-27.${league}.json`), text);
    } catch {
      down.push(`openfootball ${league}`);
    }
  }
  // Squad articles: who has left, and the starts of Championship men. 44 pages, so at most twice a day.
  const file = join(CAME, "wikipedia-2627/squads.csv");
  if (!has("no-squads") && (!existsSync(file) || Date.now() - statSync(file).mtimeMs > 12 * 3600_000)) {
    const dir = join(RAW, "wikipedia-2627");
    await rm(dir, { recursive: true, force: true });
    const r = await run(["bun", "scripts/data/fetch-squads.ts"], SHADOW);
    if (r.code === 0) {
      await swap(dir, "wikipedia-2627");
      say("squad articles read");
    } else down.push(`the squad articles (${r.text.trim().split("\n").at(-1)?.slice(0, 120)})`);
  }
  return down;
}

const TOLD = {
  goals: "the list of goals",
  cards: "the list of cards",
  "match-xg": "the chances of a match",
  "player-match-xg": "the chances of a man",
};
const table = async (dir: string, f: string) => fromCsv(await Bun.file(join(dir, `${f}.csv`)).text());

/** Results that count, by the base's own source, checked against the others; odd ones held back. */
async function check(morning: string): Promise<{ held: Held[]; fresh: string[]; notes: string[] }> {
  const old = join(ROOT, "data/raw"),
    base = join(old, "nightly"),
    came = join(CAME, "nightly"),
    notes: string[] = [];
  for (const id of ["nightly", "season-2627", "fbref-2627", "wikipedia-2627"]) {
    await rm(join(RAW, id), { recursive: true, force: true });
    // Contents, never the link itself: a copied link would let the lines below write into the base's own files.
    await cp(join(old, id), join(RAW, id), { recursive: true, dereference: true });
    if (lstatSync(join(RAW, id)).isSymbolicLink() || realpathSync(join(RAW, id)) === realpathSync(join(old, id)))
      stop(`${join(RAW, id)} leads to the base's own files; nothing was written`);
    if (existsSync(join(CAME, id))) await cp(join(CAME, id), join(RAW, id), { recursive: true, dereference: true });
  }
  for (const l of Object.values(LEAGUES)) {
    const f = `openfootball/2026-27.${l}.json`;
    await cp(join(existsSync(join(CAME, f)) ? CAME : old, f), join(RAW, f));
  }

  const was = await table(base, "matches"),
    known = new Set(was.filter((r) => r.status === "played").map((r) => r.match_id!));
  const m = pinnedMatches(was, await table(came, "matches"));
  if (m.revised.length)
    notes.push(
      `${m.revised.length} results from before ${morning} have changed at the source since; the base's are kept (${m.revised.join(", ")}).`,
    );
  const isNew = (r: { match_id?: string }) => !known.has(r.match_id!);
  const t = { matches: m.rows, squads: await table(came, "squads") } as Tables;
  for (const f of ["goals", "cards", "match-xg", "player-match-xg"] as const) {
    const p = pinned(await table(base, f), await table(came, f), morning);
    t[f] = p.rows;
    if (p.revised)
      notes.push(
        `${p.revised} rows of ${TOLD[f]} from before ${morning} have changed at the source since; the base's are kept.`,
      );
  }
  const published = await table(came, "table");
  // A result, or a half of one, that the lists do not have.
  const off = unlike(t.matches, published, now());
  if (off.length)
    stop(
      `the published table does not follow from the results for ${off.join(", ")}; the last forecast stays. Try again later.`,
    );

  const other: Record<string, Scores> = { "season-2627": new Map(), openfootball: new Map() };
  const name = new Map(t.matches.flatMap((r) => [r.home!, r.away!]).map((n) => [club(n), n]));
  for (const r of await table(join(RAW, "season-2627"), "results"))
    other["season-2627"]!.set(
      `Premier League|${name.get(club(r.home_team!))}|${name.get(club(r.away_team!))}`,
      `${r.home_goals}-${r.away_goals}`,
    );
  for (const [league, file] of Object.entries(LEAGUES))
    for (const r of (
      await json<{ matches: { team1: string; team2: string; score?: { ft?: number[] } }[] }>(
        join(RAW, `openfootball/2026-27.${file}.json`),
      )
    ).matches)
      if (r.score?.ft)
        other.openfootball!.set(
          `${league}|${name.get(club(r.team1))}|${name.get(club(r.team2))}`,
          r.score.ft.join("-"),
        );
  const held = odd(t, isNew, other, now());
  const fine = hold(t, held);
  const write = (dir: string, f: string, rows: Row[]) => Bun.write(join(RAW, dir, `${f}.csv`), toCsv(rows));
  await write("nightly", "table", league(fine.matches, published));
  fine.matches = ahead(fine.matches);
  for (const [f, rows] of Object.entries(fine)) await write("nightly", f, rows);
  // A change of manager from before the base's morning is told as the base had it.
  await write("nightly", "manager-spells", [
    ...(await table(base, "manager-spells")).filter((r) => r.first_match! < morning),
    ...(await table(came, "manager-spells")).filter((r) => r.first_match! >= morning),
  ]);

  // The project's own checks on the same files. Scores and tables must hold. Totals of men may differ for some days,
  // because the sources do not take in a match day at the same time; that is said, and not more.
  const v = await run(["bun", "scripts/data/verify-sources.ts"], SHADOW),
    file = join(SHADOW, "data/verification.json");
  if (!existsSync(file) || statSync(file).mtimeMs < Date.now() - 60_000)
    stop(`the source checks did not run:\n${v.text}`);
  const failed = (
    await json<{ checks: { name: string; passed: boolean; agreed: number; compared: number }[] }>(file)
  ).checks.filter((c) => !c.passed);
  const hard = failed.filter((c) => /scores|tables/.test(c.name));
  if (hard.length) stop(`the source checks failed, the last forecast stays: ${hard.map((c) => c.name).join("; ")}`);
  for (const c of failed) notes.push(`Sources not level: ${c.name} (${c.agreed} of ${c.compared} agree).`);

  notes.push(...(await even(fine, was, write)));
  return {
    held,
    fresh: fine.matches
      .filter((r) => r.status === "played" && isNew(r))
      .map((r) => r.match_id!)
      .sort(),
    notes,
  };
}

/** Brings the men's totals to the matches that count, where a source is behind or a match is held back (see `level`). */
async function even(
  t: Tables,
  was: Row[],
  write: (dir: string, f: string, rows: Row[]) => Promise<number>,
): Promise<string[]> {
  const notes: string[] = [],
    slug = new Map(
      (await json<{ slug: string; name: string }[]>(join(ROOT, "data/clubs.json"))).map((c) => [c.name, c.slug]),
    );
  const count = (rows: Row[]) => {
    const n = new Map<string, number>();
    for (const r of rows.filter((r) => r.season === "2026" && r.status === "played"))
      for (const c of [r.home!, r.away!]) n.set(c, (n.get(c) ?? 0) + 1);
    return n;
  };
  const games = count(t.matches),
    before = count(was);

  // Premier League men: starts and minutes of a match held back are in the source's totals. Older seasons stay.
  const men = level(
    t.squads.filter((r) => r.season === "2026"),
    "club",
    "starts",
    ["appearances", "starts", "minutes"],
    games,
  );
  await write("nightly", "squads", [...t.squads.filter((r) => r.season !== "2026"), ...men.rows]);
  if (men.clubs.length)
    notes.push(`Minutes are told without the match held back, in proportion, for ${men.clubs.join(", ")}.`);

  // Championship men: the articles run a few days behind. As far behind as they were for the base is left as it is.
  const league2 = new Set(
    t.matches.filter((r) => r.season === "2026" && r.competition === "Championship").map((r) => r.home!),
  );
  const covered = (rows: Row[], c: string) =>
    Math.round(rows.filter((r) => r.club === slug.get(c)).reduce((s, r) => s + Number(r.starts || 0), 0) / 11);
  const then = await table(join(ROOT, "data/raw/wikipedia-2627"), "squads");
  const want = new Map(
    [...league2].map((c) => [slug.get(c)!, games.get(c)! - Math.max(0, before.get(c)! - covered(then, c))]),
  );
  const articles = level(
    await table(join(RAW, "wikipedia-2627"), "squads"),
    "club",
    "starts",
    ["starts", "subs", "appearances"],
    want,
  );
  await write("wikipedia-2627", "squads", articles.rows);
  if (articles.clubs.length)
    notes.push(
      `Starts in the Championship are scaled to the matches played for ${articles.clubs.length} clubs whose articles cover another number.`,
    );

  // Shots, assists and clean sheets of Premier League men come from a set that is renewed about once a week.
  const files = ["players_data_light-2026_2027", "players_data-2026_2027"],
    events = await table(join(RAW, "season-2627"), "match_events");
  const eng = (r: Row) => r.Comp!.includes("Premier League"),
    nation = new Map<string, string>(),
    lost: string[] = [];
  for (const c of games.keys()) nation.set(club(c), c);
  let late: string[] = [];
  // Whom the base itself did not find: it tells fewer assists than its own file has for him.
  const base = {
    told: await json<{ club: string; player: string; assists: number }[]>(
      join(ROOT, "data/forecast", BASE, "players.json"),
    ),
    file: (await table(join(ROOT, "data/raw/fbref-2627"), files[0]!)).filter(eng),
  };
  const joined = new Set<string>();
  for (const f of files) {
    const all = await table(join(RAW, "fbref-2627"), f),
      own = all.filter(eng).map((r) => ({ ...r, Squad: nation.get(club(r.Squad!)) ?? r.Squad! }) as Row);
    const has = new Map<string, number>();
    for (const r of own) has.set(r.Squad!, (has.get(r.Squad!) ?? 0) + Number(r.Starts || 0) / 11);
    const behind = [...has]
      .filter(([c, n]) => Math.round(n) < (games.get(c) ?? 0))
      .map(([c, n]) => [c, Math.round(n)] as const);
    late = behind.map((b) => b[0]);
    let changed = behind.length > 0;
    for (const c of has.keys())
      for (const [theirs, ours] of namesakes(
        own.filter((r) => r.Squad === c).map((r) => r.Player!),
        men.rows.filter((r) => r.club === c && Number(r.minutes)).map((r) => r.player!),
      )) {
        for (const r of own) if (r.Squad === c && r.Player === theirs) r.Player = ours;
        const had = Number(base.file.find((r) => r.Player === theirs && club(r.Squad!) === club(c))?.Ast ?? 0),
          said = base.told.find((p) => p.player === ours && p.club === slug.get(c))?.assists ?? 0;
        if (had > said)
          joined.add(`${ours} of ${c} (${theirs} there; ${had} assists by the base's morning, the base said ${said})`);
        changed = true;
      }
    if (!changed) continue;
    const up = level(
      own,
      "Squad",
      "Starts",
      ["Sh", "SoT", "TklW", "Int", "Fls", "Fld", "Crs", "Off"],
      new Map(behind.map(([c]) => [c, games.get(c)!])),
    ).rows;
    for (const [c, n] of behind) {
      const mine = t.matches
        .filter((r) => r.season === "2026" && r.status === "played" && (r.home === c || r.away === c))
        .sort((a, b) => (a.date_uk! < b.date_uk! ? -1 : 1))
        .slice(n);
      const squad = up.filter((r) => r.Squad === c),
        days = new Set(mine.map((r) => r.date_uk));
      const told = new Set(events.filter((e) => days.has(e.date)).map((e) => `${e.date}|${club(e.team!)}`));
      for (const e of events)
        if (days.has(e.date) && club(e.team!) === club(c) && e.assist_by && !credit(squad, e.assist_by, "Ast"))
          lost.push(e.assist_by);
      for (const g of mine) {
        const scored = Number(g.home === c ? g.home_score : g.away_score),
          against = Number(g.home === c ? g.away_score : g.home_score);
        if (scored && !told.has(`${g.date_uk}|${club(c)}`)) lost.push(`${c} on ${g.date_uk}`);
        // The one goalkeeper who has started every match since keeps the clean sheet.
        if (!against && squad.some((r) => "CS" in r)) {
          const since = men.rows
            .filter((r) => r.club === c && r.player_position === "Goalkeeper")
            .filter(
              (r) =>
                Number(r.starts) - Number(squad.find((s) => sameMan(s.Player!, r.player!))?.Starts || 0) >= mine.length,
            );
          if (since.length !== 1 || !credit(squad, since[0]!.player!, "CS"))
            lost.push(`the clean sheet of ${c} on ${g.date_uk}`);
        }
      }
    }
    await write("fbref-2627", f, [...all.filter((r) => !eng(r)), ...up]);
  }
  if (late.length)
    notes.push(
      `Shots, tackles and fouls of the men are a match or more behind for ${late.length} Premier League clubs and scaled up; assists and clean sheets since are added from the match lists.`,
    );
  if (joined.size)
    notes.push(
      `Found under another name in the file with shots and assists, which the base had missed: ${[...joined].join("; ")}.`,
    );
  if (lost.length) notes.push(`No man could be credited for: ${[...new Set(lost)].join(", ")}.`);
  return notes;
}

/** Whether a forecast learned from exactly these matches. */
export const isSame = (learned: string[] | undefined, fresh: string[]) =>
  !!learned && JSON.stringify([...learned].sort()) === JSON.stringify([...fresh].sort());

/* ---------- the engine ---------- */

/** The engine built inside the folder with the new results, from sources that match the base's hash list. */
export async function build(threads: string): Promise<string> {
  // The source the base was made with, kept as an archive: the working engine may have moved on since.
  const kept = join(ROOT, `data/processed/frozen/engine-${BASE}-source.tar.gz`),
    fresh = join(WORK, "source");
  await rm(fresh, { recursive: true, force: true });
  await mkdir(fresh, { recursive: true });
  await mkdir(join(SHADOW, "engine"), { recursive: true });
  const u = await run(
    existsSync(kept)
      ? ["tar", "-xzf", kept, "-C", fresh]
      : ["rsync", "-a", "--exclude", "target", join(ROOT, "engine"), fresh],
    ROOT,
  );
  if (u.code !== 0) stop(`unpacking the engine: ${u.text}`);
  // By content, so an unchanged file keeps its time and is not built again.
  const r = await run(
    [
      "rsync",
      "-a",
      "--delete",
      "--checksum",
      "--no-times",
      "--exclude",
      "target",
      `${join(fresh, "engine")}/`,
      `${join(SHADOW, "engine")}/`,
    ],
    ROOT,
  );
  if (r.code !== 0) stop(`copying the engine: ${r.text}`);
  for (const l of (await Bun.file(LIST).text()).trim().split("\n")) {
    const [hash, file] = l.split(/\s+/) as [string, string];
    if (file.startsWith("engine/") && (await sha(join(SHADOW, file))) !== hash)
      stop(`${file} is not the file ${BASE} was frozen with`);
  }
  const target = join(WORK, "target");
  const b = await run(["nice", "cargo", "build", "--release", "-j", threads], join(SHADOW, "engine"), {
    CARGO_TARGET_DIR: target,
  });
  if (b.code !== 0) stop(b.text.slice(-3000));
  return join(target, "release/engine");
}

type Entry = { file: string; sha256: string; logged_at: string };
type Log = {
  base: string;
  written_at: string;
  data_through: string;
  learned_from: number;
  learned: string[];
  weight: number;
  layer_weight: number;
  matches: { fixture_id: string; chances: { shown: [number, number, number] } }[];
  record: LiveRecord[];
  proof: Omit<LiveState["proof"], "method">;
};
const INDEX = join(LIVE, "log/index.json");
export const index = async (): Promise<Entry[]> => (existsSync(INDEX) ? json(INDEX) : []);
/** Written beside and renamed, so a cut never leaves half a file. */
export const put = async (path: string, v: unknown) => {
  await Bun.write(`${path}.tmp`, JSON.stringify(v));
  await rename(`${path}.tmp`, path);
};

async function main() {
  const lock = join(WORK, "running"),
    threads = arg("threads", "5");
  await mkdir(WORK, { recursive: true });
  if (existsSync(lock)) {
    const pid = Number(await Bun.file(lock).text());
    try {
      process.kill(pid, 0);
      stop(`another live run is going (process ${pid})`);
    } catch (e) {
      if ((e as Error).message.startsWith("another")) throw e;
    }
  }
  await Bun.write(lock, String(process.pid));
  try {
    for (const f of ["base/layer.json", `base/${BASE}.json`])
      if (!existsSync(join(LIVE, f)))
        stop(`${f} is missing. Make it once, in engine/: "engine live-replay", then "engine live-base ${BASE}"`);
    const before = await untouchable();
    const morning = (await json<{ morning: string }>(join(LIVE, `base/${BASE}.json`))).morning;
    if (!existsSync(DATA))
      stop(`${DATA} is missing. Make it once, while the files are the base's own: bun scripts/live/run.ts --seal-data`);
    const own = new Set((await Bun.file(DATA).text()).trim().split("\n")),
      here = (await dataHashes()).trim().split("\n"),
      other = here.filter((l) => !own.has(l));
    if (other.length || here.length !== own.size)
      stop(
        `the files the base was made from are not the same any more, nothing was run: ${
          other
            .slice(0, 5)
            .map((l) => l.slice(66))
            .join(", ") || "some are missing"
        }`,
      );
    await shadow();
    const down = has("no-fetch") ? [] : await fetchNew();
    if (!existsSync(join(CAME, "nightly/matches.csv"))) stop("no results have been fetched yet");
    const { held, fresh, notes } = await check(morning);
    for (const n of [...notes, ...down.map((d) => `${d} could not be read; its last copy is used`)]) say(`note: ${n}`);
    for (const h of held) say(`held back ${h.fixture_id}: ${h.reason}`);

    // Every log is as it was when it was hashed.
    const logs = await index();
    for (const e of logs)
      if ((await sha(join(LIVE, "log", e.file))) !== e.sha256) stop(`log ${e.file} has changed since it was written`);
    // A full run looks at the folder that is shown, a log-only run at the last log: a log may already know more than the folder.
    const link = join(LIVE, "latest"),
      file = has("log-only") ? logs.at(-1)?.file : existsSync(link) ? `${readlinkSync(link)}.json` : undefined;
    const last = file && existsSync(join(LIVE, "log", file)) ? await json<Log>(join(LIVE, "log", file)) : undefined;
    say(`${fresh.length} new results since the base, ${held.length} held back`);
    // A forecast from another base is an old one, whatever it learned.
    if (!has("force") && last?.base === BASE && isSame(last.learned, fresh)) {
      say("nothing new: the last forecast stays");
      return;
    }

    const engine = await build(threads);
    const stamp = now().replace(/[-:]/g, ""),
      name = `${stamp}.json`,
      out = `data/processed/next-${stamp}`;
    let entry: Entry | undefined;
    // The log is hashed the moment it is there. Only matches that kick off after that count.
    const seal = async (l: string) => {
      if (!l.startsWith(`log/${name} written`)) return;
      entry = { file: name, sha256: await sha(join(LIVE, "log", name)), logged_at: now() };
      await put(INDEX, [...logs, entry]);
      say(`logged ${entry.sha256.slice(0, 12)} at ${entry.logged_at}`);
    };
    const r = await run(
      [
        ...(process.platform === "darwin" ? ["caffeinate", "-i"] : []),
        "nice",
        engine,
        "live-run",
        BASE,
        name,
        ...(has("log-only") ? [] : [out, arg("seasons", "200000")]),
      ],
      join(SHADOW, "engine"),
      { ENGINE_THREADS: threads, RAYON_NUM_THREADS: threads },
      seal,
    );
    await Bun.write(join(WORK, "last-run.txt"), r.text);
    if (r.code !== 0 || !entry) stop(`the engine stopped, the last forecast stays:\n${r.text.slice(-2000)}`);
    say(r.text.split("\n").find((l) => l.includes("matches learned since")) ?? "");
    const log = await json<Log>(join(LIVE, "log", name));
    // Called before the switch, so a run that touched the base is never shown.
    const proof = async () => {
      const touched = changed(before, await untouchable());
      if (touched.length)
        stop(`files of the base changed during the run, the last forecast stays: ${touched.slice(0, 5).join(", ")}`);
      say(`${before.size} files of the base are unchanged`);
    };
    if (has("log-only")) await proof();
    else
      await publish(proof, join(SHADOW, out), stamp, log, held, [
        ...notes,
        ...down.map((d) => `The source ${d} could not be read; its last copy is used.`),
      ]);
  } finally {
    await rm(lock, { force: true });
  }
}

/** The limits of the base that also hold for a live folder: it has no journeys, and one match has been played since. */
export const stillTrue = (limits: string[], learned: Set<string>) =>
  limits
    .filter((x) => !/^A journey is|^Play-off dates in the journeys/.test(x))
    .map((x) => (learned.has("2645349") ? x.replace(/ The match of Chelsea and Aston Villa listed for .*$/, "") : x));

/** A match is judged on the last log before its kick-off, also when another version was the base then. That is told. */
export function olderBase(
  record: { hash: string }[],
  logs: { sha256: string; base: string }[],
  base: string,
): string[] {
  const n = new Map<string, number>();
  for (const r of record) {
    const was = logs.find((l) => l.sha256 === r.hash)?.base;
    if (was && was !== base) n.set(was, (n.get(was) ?? 0) + 1);
  }
  return [...n].map(
    ([was, k]) =>
      `${k} of the ${record.length} judged matches ${k === 1 ? "was" : "were"} logged before kick-off while ${was} was the base: their record compares live with ${was}, not with ${base}.`,
  );
}

/** Turns the engine's folder into a whole live folder, checks it, and switches `latest` in one step. */
async function publish(
  proof: () => Promise<void>,
  from: string,
  stamp: string,
  log: Log,
  held: Held[],
  notes: string[],
) {
  const base = join(ROOT, "data/forecast", BASE),
    stage = join(LIVE, `.next-${stamp}`);
  await rename(from, stage);
  const folder = async (d: string): Promise<Folder> => ({
    season: await json<SeasonForecast>(join(d, "season.json")),
    fixtures: await json<FixtureForecast[]>(join(d, "fixtures.json")),
    awards: await json<Award[]>(join(d, "awards.json")),
    bracket: await json<Bracket>(join(d, "bracket.json")),
  });
  const [b, l] = [await folder(base), await folder(stage)];
  // The folder says what the log said.
  const by = new Map(log.matches.map((m) => [m.fixture_id, m.chances.shown]));
  let gap = 0;
  for (const f of l.fixtures)
    if (f.forecast) {
      const s = by.get(f.id) ?? stop(`${f.id} is in the folder and not in the log`);
      [f.forecast.home, f.forecast.draw, f.forecast.away].forEach((x, i) => {
        gap = Math.max(gap, Math.abs(x - s[i]!));
      });
    }
  if (gap > 2e-5 || l.fixtures.filter((f) => f.forecast).length !== by.size)
    stop(`match chances differ from the log by ${gap}`);
  const state: LiveState = {
    base: { id: BASE, hash: await sha(LIST) },
    generated_at: now(),
    learned_at: log.learned_from ? log.written_at : null,
    learned_from: log.learned_from,
    weight: log.weight,
    proof: {
      ...log.proof,
      method:
        "Mean gain in the logarithm of the chance given to the result, on matches both forecasts were logged for before kick-off. The interval stays right however often one looks (normal-mixture confidence sequence); matches of one week go together. Nothing is called proven before 100 matches.",
    },
    shifts: shifts(b, l),
    held_back: held,
  };
  const made = await Promise.all(
    (await index()).map(async (e) => ({
      sha256: e.sha256,
      base: (await json<{ base: string }>(join(LIVE, "log", e.file))).base,
    })),
  );
  const season = {
    ...l.season,
    model: `engine-${BASE} live`,
    generated_at: state.generated_at,
    limits: [
      `Live: started from ${BASE} and learned from ${log.learned_from} matches since. The chances shown are the base moved ${Math.round(100 * log.weight)}% of the way to what live says.`,
      ...(log.proof.better ? [] : ["Live is not proven better than the base."]),
      ...olderBase(log.record, made, BASE),
      ...notes,
      ...held.map((h) => `Held back, still counted as unplayed: match ${h.fixture_id}. ${h.reason}`),
      ...stillTrue(l.season.limits, new Set(log.learned)),
    ],
  };
  await put(join(stage, "season.json"), season);
  await put(join(stage, "live.json"), state);
  await put(
    join(stage, "record.json"),
    log.record.toSorted((x, y) => (x.kickoff_utc < y.kickoff_utc ? 1 : x.kickoff_utc > y.kickoff_utc ? -1 : 0)),
  );
  const c = await run(["bun", "contracts/check.ts", stage], ROOT);
  if (c.code !== 0 || !c.text.includes("PASS"))
    stop(`the folder does not pass the contract, the last forecast stays:\n${c.text.slice(0, 2000)}`);
  await proof();
  await rename(stage, join(LIVE, stamp));
  await rm(join(LIVE, ".latest"), { force: true });
  await symlink(stamp, join(LIVE, ".latest"));
  await rename(join(LIVE, ".latest"), join(LIVE, "latest"));
  say(`${c.text.trim()}; live/latest is ${stamp}`);
  const old = (await readdir(LIVE))
    .filter((f) => /^\d{8}T\d{6}Z$/.test(f))
    .sort()
    .slice(0, -KEEP);
  for (const f of old) await rm(join(LIVE, f), { recursive: true });
}

// A mistyped option must not start a real run.
if (import.meta.main) {
  const known = ["log-only", "no-fetch", "force", "base", "seasons", "threads", "no-squads", "seal-data"],
    odd = process.argv.slice(2).filter((a) => a.startsWith("--") && !known.includes(a.slice(2)));
  if (odd.length) {
    console.error(`${odd.join(", ")}: not known. There is ${known.map((k) => `--${k}`).join(", ")}.`);
    process.exit(2);
  }
}
if (import.meta.main && has("seal-data")) {
  if (existsSync(DATA)) stop(`${DATA} is already there`);
  await Bun.write(DATA, await dataHashes());
  say(`sealed ${(await dataHashes()).trim().split("\n").length} files`);
  process.exit(0);
}
if (import.meta.main)
  await main().catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
