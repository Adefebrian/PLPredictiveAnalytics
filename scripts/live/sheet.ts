// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/**
 * One match forecast again after its team sheets, as a second version beside the live one. The live folder, the base and the
 * season's chances stay as they are.
 *
 *   bun scripts/live/sheet.ts --new everton       make an empty file for the next match of a club (or a match number)
 *   bun scripts/live/sheet.ts FILE [FILE ...]     forecast the matches of these files again (about five minutes, for one or for ten)
 *   bun scripts/live/sheet.ts --judge             both versions on the matches that have been played since
 *   options: --threads 5, --late (after kick-off: made, but marked as not counting),
 *            --rehearse (with made-up elevens: written to data/processed/live/rehearsal, never to the live folder)
 *
 * Elevens are typed in by a person: the open address of Matchday Nightly does not carry them. Rules and tests: docs/model/live.md.
 */
import { existsSync, readlinkSync } from "node:fs";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseCsv } from "../data/lib/csv.ts";
import {
  BASE,
  LIVE,
  ROOT,
  SHADOW,
  WORK,
  arg,
  changed,
  has,
  index,
  json,
  link,
  now,
  put,
  run,
  say,
  sha,
  stop,
  untouchable,
} from "./run.ts";
import { type Man, parse, template } from "./teamsheet.ts";

type Chances = { home: number; draw: number; away: number };
type Fixture = {
  id: string;
  competition: string;
  kickoff_utc: string;
  home: string;
  away: string;
  status: string;
  forecast?: Chances & { expected_goals: { home: number; away: number }; grid: number[][]; leverage: unknown };
};
type Report = {
  fixture_id: string;
  home: { players: (Man & Record<string, number>)[] };
  away: { players: (Man & Record<string, number>)[] };
};
/** The live forecast of the match as it was before the team sheet, kept with the new one so that both can be judged. */
type Shot = Chances & { grid: number[][] };
type Told = Chances & { expected_goals: { home: number; away: number } };
export type SheetEntry = {
  fixture_id: string;
  competition: string;
  home: string;
  away: string;
  kickoff_utc: string;
  folder: string;
  made_at: string;
  /** Made before kick-off. Only these are ever judged. */
  counts: boolean;
  /** Whether the eleven moved the goals: not in the Championship, where nothing could be tested. */
  goals_moved: boolean;
  /** Hash of the forecast file, taken when it was written. */
  sha256: string;
  live: { folder: string; log_sha256: string };
  before: Told;
  after: Told;
};

/** A rehearsal with made-up elevens goes beside the working files, never among the forecasts. */
const SHEETS = has("rehearse") ? join(WORK, "rehearsal") : join(LIVE, "sheets"),
  BLANK = join(SHEETS, "in"),
  LIST = join(SHEETS, "index.json");
const entries = async (): Promise<SheetEntry[]> => (existsSync(LIST) ? json(LIST) : []);
const latest = () => join(LIVE, readlinkSync(join(LIVE, "latest")));
const same = (a: unknown, b: unknown) => Bun.deepEquals(a, b);
const told = (f: NonNullable<Fixture["forecast"]>): Told => ({
  home: f.home,
  draw: f.draw,
  away: f.away,
  expected_goals: f.expected_goals,
});
const tell = (t: Told) =>
  `${[t.home, t.draw, t.away].map((x) => `${(100 * x).toFixed(1)}%`).join(" / ")}, goals ${t.expected_goals.home.toFixed(2)} and ${t.expected_goals.away.toFixed(2)}`;

async function blank(which: string) {
  const at = latest(),
    all = await json<Fixture[]>(join(at, "fixtures.json")),
    reports = await json<Report[]>(join(at, "reports.json"));
  const f =
    all
      .filter(
        (f) => f.forecast && (f.id === which || ((f.home === which || f.away === which) && f.kickoff_utc > now())),
      )
      .sort((a, b) => (a.kickoff_utc < b.kickoff_utc ? -1 : 1))[0] ??
    stop(`no match to come for "${which}". Use a match number or a club as the site writes it, such as aston-villa`);
  const r = reports.find((r) => r.fixture_id === f.id)!,
    file = join(BLANK, `${f.id}.txt`);
  if (existsSync(file)) stop(`${file} is there already`);
  await mkdir(BLANK, { recursive: true });
  await Bun.write(file, template(f, { home: r.home.players, away: r.away.players }));
  say(`${f.home} v ${f.away}, ${f.kickoff_utc}: fill in ${file}`);
}

/** The working engine, built inside the folder that holds the new results. */
async function build(threads: string): Promise<string> {
  const home = join(SHADOW, "sheet");
  await mkdir(home, { recursive: true });
  const r = await run(
    [
      "rsync",
      "-a",
      "--delete",
      "--checksum",
      "--no-times",
      "--exclude",
      "target",
      `${join(ROOT, "engine")}/`,
      `${home}/`,
    ],
    ROOT,
  );
  if (r.code !== 0) stop(`copying the engine: ${r.text}`);
  const target = join(WORK, "target-sheet"),
    b = await run(["nice", "cargo", "build", "--release", "-j", threads], home, { CARGO_TARGET_DIR: target });
  if (b.code !== 0) stop(b.text.slice(-3000));
  return join(target, "release/engine");
}

async function again(files: string[]) {
  const started = now(),
    threads = arg("threads", "5"),
    at = latest(),
    stamp = basename(at),
    before = await untouchable();
  const log = (await index()).find((e) => e.file === `${stamp}.json`) ?? stop(`no log for the live forecast ${stamp}`);
  if ((await sha(join(LIVE, "log", log.file))) !== log.sha256) stop(`log ${log.file} has changed since it was written`);
  const on = (await json<{ base: string }>(join(LIVE, "log", log.file))).base;
  if (on !== BASE) stop(`the live forecast ${stamp} was made from ${on}, not ${BASE}: run scripts/live/run.ts first`);
  const fixtures = await json<Fixture[]>(join(at, "fixtures.json")),
    reports = await json<Report[]>(join(at, "reports.json"));
  const shapes = [
    ...new Set(
      (fixtures as unknown as { forecast?: { formations: Record<string, { formation: string }[]> } }[]).flatMap((f) =>
        f.forecast
          ? Object.values(f.forecast.formations)
              .flat()
              .map((x) => x.formation)
          : [],
      ),
    ),
  ].sort();
  const sheets = [];
  for (const file of files) {
    try {
      sheets.push(
        parse(
          await Bun.file(file).text(),
          (id) => {
            const r = reports.find((r) => r.fixture_id === id);
            if (!r) throw new Error(`match ${id} is not to come in the live forecast`);
            return { home: r.home.players, away: r.away.players };
          },
          shapes,
        ),
      );
    } catch (e) {
      stop(`${file}: ${(e as Error).message}`);
    }
  }
  if (new Set(sheets.map((s) => s.fixture_id)).size !== sheets.length) stop("two files are for the same match");
  const of = (id: string) => fixtures.find((f) => f.id === id)!;
  for (const s of sheets)
    if (of(s.fixture_id).kickoff_utc <= started && !has("late"))
      stop(
        `${of(s.fixture_id).home} v ${of(s.fixture_id).away} kicked off at ${of(s.fixture_id).kickoff_utc}. With --late it is made and marked as not counting`,
      );

  const engine = await build(threads),
    out = `data/processed/sheets-${started.replace(/[-:]/g, "")}`;
  for (const f of ["goal-model-v3.2-lineup.json"])
    await link(join(ROOT, "data/processed", f), join(SHADOW, "data/processed", f));
  await mkdir(join(SHADOW, out), { recursive: true });
  await Bun.write(join(SHADOW, out, "sheets.json"), JSON.stringify(sheets));
  const r = await run(
    ["caffeinate", "-i", "nice", engine, "team-sheet", `data/forecast/live/log/${log.file}`, `${out}/sheets.json`, out],
    join(SHADOW, "sheet"),
    { ENGINE_THREADS: threads, RAYON_NUM_THREADS: threads, ENGINE_BASE: BASE },
  );
  await Bun.write(join(WORK, "last-sheet.txt"), r.text);
  if (r.code !== 0) stop(`the engine stopped, nothing was written:\n${r.text.slice(-2000)}`);

  // The live folder with these matches exchanged has to be as sound as the live folder itself.
  const trial = join(SHADOW, out, "whole");
  await cp(at, trial, { recursive: true });
  const [f2, r2, t2, a2] = [
    structuredClone(fixtures),
    structuredClone(reports),
    await json<{ fixture_id: string }[]>(join(at, "timelines.json")),
    await json<{ club: string; player: string; next: number[] }[]>(join(at, "availability.json")),
  ];
  const lines = new Map<string, unknown[]>(),
    made: { id: string; fixture: NonNullable<Fixture["forecast"]>; report: Report; rates: { moved: boolean } }[] = [];
  for (const s of sheets) {
    const id = s.fixture_id,
      dir = join(SHADOW, out, id),
      i = f2.findIndex((f) => f.id === id),
      k = r2.findIndex((r) => r.fixture_id === id);
    const was = await json<{ fixture: Record<string, unknown>; report: unknown }>(join(dir, "before.json")),
      { leverage, ...stated } = fixtures[i]!.forecast!;
    const { leverage: _, ...again } = was.fixture;
    // Without a team sheet the step must say exactly what the live folder says; then only the sheet can have moved anything.
    if (!same(again, stated) || !same(was.report, reports[k]))
      stop(
        `${id}: without the team sheet the engine does not repeat the live forecast. Run "bun scripts/live/run.ts --force" and try again`,
      );
    const fixture = { ...(await json<NonNullable<Fixture["forecast"]>>(join(dir, "fixture.json"))), leverage },
      report = await json<Report>(join(dir, "report.json"));
    f2[i]!.forecast = fixture;
    r2[k] = report;
    lines.set(id, await json<unknown[]>(join(dir, "timelines.json")));
    for (const side of ["home", "away"] as const) {
      const club = fixtures[i]![side],
        nth = fixtures
          .filter((f) => f.forecast && (f.home === club || f.away === club))
          .sort((a, b) => (a.kickoff_utc < b.kickoff_utc ? -1 : 1))
          .findIndex((f) => f.id === id);
      for (const a of a2)
        if (a.club === club) {
          const m = report[side].players.find((p) => p.player === a.player);
          if (m) a.next[nth] = Math.max(a.next[nth]!, m.plays!);
        }
    }
    made.push({ id, fixture, report, rates: await json(join(dir, "rates.json")) });
  }
  const t3 = [...t2.filter((t) => !lines.has(t.fixture_id)), ...[...lines.values()].flat()];
  for (const [name, v] of [
    ["fixtures", f2],
    ["reports", r2],
    ["timelines", t3],
    ["availability", a2],
  ] as const)
    await Bun.write(join(trial, `${name}.json`), JSON.stringify(v));
  const c = await run(["bun", "contracts/check.ts", trial], ROOT);
  if (c.code !== 0 || !c.text.includes("PASS"))
    stop(
      `with the team sheets in place the folder does not pass the contract, nothing was written:\n${c.text.slice(0, 2000)}`,
    );
  const g = await run([engine, "agree-sheet", `${out}/whole`], join(SHADOW, "sheet"));
  if (g.code !== 0)
    stop(`the numbers of a match disagree with each other, nothing was written:\n${g.text.slice(-3000)}`);

  const touched = changed(before, await untouchable());
  if (touched.length)
    stop(`files of the base changed during the run, nothing was written: ${touched.slice(0, 5).join(", ")}`);
  const list = await entries();
  for (const m of made) {
    const f = of(m.id),
      made_at = now(),
      folder = `${m.id}/${made_at.replace(/[-:]/g, "")}`,
      dir = join(SHEETS, folder),
      counts = made_at < f.kickoff_utc;
    const note =
      "Made after the team sheet, for this match alone. The chances of the season and of every other match are those of the live forecast.";
    await mkdir(dir, { recursive: true });
    const text = JSON.stringify({
      after_team_sheet: true,
      note,
      made_at,
      counts,
      sheet: sheets.find((s) => s.fixture_id === m.id),
      rates: m.rates,
      live: stamp,
      before: { ...told(f.forecast!), grid: f.forecast!.grid },
      fixture: { ...f, forecast: m.fixture },
      report: m.report,
      timelines: lines.get(m.id),
    });
    await Bun.write(join(dir, "forecast.json"), text);
    const e: SheetEntry = {
      fixture_id: m.id,
      competition: f.competition,
      home: f.home,
      away: f.away,
      kickoff_utc: f.kickoff_utc,
      folder,
      made_at,
      counts,
      goals_moved: m.rates.moved,
      sha256: await sha(join(dir, "forecast.json")),
      live: { folder: stamp, log_sha256: log.sha256 },
      before: told(f.forecast!),
      after: told(m.fixture),
    };
    list.push(e);
    await put(LIST, list);
    say(
      `${f.home} v ${f.away}${counts ? "" : " (after kick-off, does not count)"}\n   before the team sheet: ${tell(e.before)}\n   after it:              ${tell(e.after)}${m.rates.moved ? "" : "  (goals not moved: the step is proven for the Premier League only)"}\n   ${join(dir, "forecast.json")}`,
    );
  }
  await rm(join(SHADOW, out), { recursive: true });
  say(`${before.size} files of the base are unchanged`);
}

/** Loss of the chance given to what happened: exact score and win, draw, loss. */
export const loss = (f: { home: number; draw: number; away: number; grid: number[][] }, h: number, a: number) =>
  [-Math.log(f.grid[Math.min(h, 7)]![Math.min(a, 7)]!), -Math.log(h > a ? f.home : h === a ? f.draw : f.away)] as const;
async function judge() {
  const rows = parseCsv(await Bun.file(join(SHADOW, "data/raw/nightly/matches.csv")).text()).filter(
      (r) => r.status === "played",
    ),
    done = new Map(rows.map((r) => [r.match_id!, r]));
  const last = new Map<string, SheetEntry>();
  for (const e of await entries())
    if (e.counts && e.made_at < (done.get(e.fixture_id)?.kickoff_utc ?? "")) last.set(e.fixture_id, e);
  const v: { e: SheetEntry; d: [number, number] }[] = [];
  for (const e of last.values()) {
    const file = join(SHEETS, e.folder, "forecast.json"),
      r = done.get(e.fixture_id)!;
    if ((await sha(file)) !== e.sha256) stop(`${file} has changed since it was written`);
    const a = await json<{ fixture: Fixture; before: Shot }>(file),
      score = [Number(r.home_score), Number(r.away_score)] as const;
    const [x, y] = [loss(a.fixture.forecast!, ...score), loss(a.before, ...score)];
    v.push({ e, d: [x[0] - y[0], x[1] - y[1]] });
    say(
      `${e.home} ${r.home_score}-${r.away_score} ${e.away}: after less before, exact score ${v.at(-1)!.d[0].toFixed(4)}, win-draw-loss ${v.at(-1)!.d[1].toFixed(4)} (below 0 is better)`,
    );
  }
  if (v.length < 2) {
    say(`${v.length} matches can be judged; an interval needs more`);
    return;
  }
  for (const k of [0, 1] as const) {
    const m = v.reduce((s, x) => s + x.d[k], 0) / v.length,
      se = Math.sqrt(v.reduce((s, x) => s + (x.d[k] - m) ** 2, 0) / (v.length - 1) / v.length);
    say(
      `${["exact score", "win, draw, loss"][k]}: ${m.toFixed(4)} [${(m - 1.96 * se).toFixed(4)}, ${(m + 1.96 * se).toFixed(4)}] over ${v.length} matches`,
    );
  }
}

if (import.meta.main) {
  const files = process.argv
    .slice(2)
    .filter((a, i, v) => !a.startsWith("--") && !["--threads", "--new", "--base"].includes(v[i - 1] ?? ""));
  const job = has("new")
    ? blank(arg("new", ""))
    : has("judge")
      ? judge()
      : files.length
        ? again(files)
        : Promise.reject(new Error("name a filled-in file, or use --new CLUB or --judge"));
  await job.catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
